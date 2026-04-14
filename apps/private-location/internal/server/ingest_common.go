package server

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/openstatushq/openstatus/apps/private-location/internal/database"
)

// ingestContext holds common data needed for ingestion
type ingestContext struct {
	Monitor  database.Monitor
	Region   database.PrivateLocation
}

// getIngestContext retrieves monitor and private location data for ingestion
func (h *privateLocationHandler) getIngestContext(ctx context.Context, token string, monitorID string) (*ingestContext, error) {
	var monitor database.Monitor
	err := h.db.Get(&monitor, "SELECT monitor.id, monitor.workspace_id, monitor.url, monitor.method, monitor.assertions, monitor.status, monitor.degraded_after FROM monitor JOIN private_location_to_monitor a ON monitor.id = a.monitor_id JOIN private_location b ON a.private_location_id = b.id WHERE b.token = ? AND monitor.deleted_at IS NULL and monitor.id = ?", token, monitorID)
	if err != nil {
		if holder := GetEvent(ctx); holder != nil {
			holder.Event["error"] = map[string]any{
				"message": err.Error(),
				"source":  "database",
				"type":    "monitor_lookup",
			}
		}
		return nil, err
	}

	var region database.PrivateLocation
	err = h.db.Get(&region, "SELECT private_location.id FROM private_location join private_location_to_monitor a ON private_location.id = a.private_location_id WHERE a.monitor_id = ? AND private_location.token = ?", monitor.ID, token)
	if err != nil {
		if holder := GetEvent(ctx); holder != nil {
			holder.Event["error"] = map[string]any{
				"message": err.Error(),
				"source":  "database",
				"type":    "private_location_lookup",
			}
		}
		return nil, err
	}

	return &ingestContext{
		Monitor: monitor,
		Region:  region,
	}, nil
}

// sendEventAndUpdateLastSeen sends the event to Tinybird and updates the last_seen_at timestamp
func (h *privateLocationHandler) sendEventAndUpdateLastSeen(ctx context.Context, data any, dataSourceName string, regionID int) {
	start := time.Now()
	err := h.TbClient.SendEvent(ctx, data, dataSourceName)
	duration := time.Since(start).Milliseconds()

	// Enrich wide event with Tinybird operation context
	if holder := GetEvent(ctx); holder != nil {
		holder.Event["tinybird"] = map[string]any{
			"datasource":  dataSourceName,
			"duration_ms": duration,
			"success":     err == nil,
		}
		if err != nil {
			holder.Event["error"] = map[string]any{
				"message": err.Error(),
				"source":  "tinybird",
			}
		}
	}

	_, dbErr := h.db.NamedExec("UPDATE private_location SET last_seen_at = :last_seen_at WHERE id = :id", map[string]any{
		"last_seen_at": time.Now().Unix(),
		"id":           regionID,
	})
	if dbErr != nil {
		if holder := GetEvent(ctx); holder != nil {
			holder.Event["db_update_error"] = map[string]any{
				"message": dbErr.Error(),
				"type":    "last_seen_update",
			}
		}
	}
}

// updateStatusPayload matches the schema expected by the workflows updateStatus endpoint.
type updateStatusPayload struct {
	MonitorID       string `json:"monitorId"`
	Status          string `json:"status"`
	Message         string `json:"message,omitempty"`
	Region          string `json:"region"`
	CronTimestamp   int64  `json:"cronTimestamp"`
	StatusCode      int    `json:"statusCode,omitempty"`
	Latency         int64  `json:"latency,omitempty"`
	CertExpiryDays  int    `json:"certExpiryDays,omitempty"`
	CertValid       bool   `json:"certValid,omitempty"`
	CertFingerprint string `json:"certFingerprint,omitempty"`
}

// checkResult holds the outcome of a single monitor check for status evaluation.
type checkResult struct {
	MonitorID     string
	StatusCode    int
	Latency       int64
	CronTimestamp int64
	Error         uint8
	Message       string
	CertExpiryDays  int
	CertValid       bool
	CertFingerprint string
}

// determineStatus derives the monitor status from the check result
// using the same logic as the cron checker.
func determineStatus(cr checkResult, mon database.Monitor) string {
	if cr.Error == 1 || (cr.StatusCode > 0 && cr.StatusCode >= 400) {
		return "error"
	}
	if mon.DegradedAfter.Valid && mon.DegradedAfter.Int64 > 0 && cr.Latency > mon.DegradedAfter.Int64 {
		return "degraded"
	}
	return "active"
}

// notifyStatusChange sends a status update to the workflows service when the
// monitor status changes. This bridges private-location checks into the
// notification system. The call is best-effort and will not fail the ingest.
func (h *privateLocationHandler) notifyStatusChange(ctx context.Context, cr checkResult, mon database.Monitor) {
	if h.workflowsURL == "" {
		return
	}

	newStatus := determineStatus(cr, mon)
	if newStatus == mon.Status {
		return
	}

	payload := updateStatusPayload{
		MonitorID:       cr.MonitorID,
		Status:          newStatus,
		Region:          "local",
		CronTimestamp:   cr.CronTimestamp,
		StatusCode:      cr.StatusCode,
		Latency:         cr.Latency,
		CertExpiryDays:  cr.CertExpiryDays,
		CertValid:       cr.CertValid,
		CertFingerprint: cr.CertFingerprint,
	}
	if newStatus == "error" {
		payload.Message = cr.Message
	}

	body, err := json.Marshal(payload)
	if err != nil {
		slog.WarnContext(ctx, "failed to marshal updateStatus payload", "error", err)
		return
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, h.workflowsURL+"/updateStatus", bytes.NewReader(body))
	if err != nil {
		slog.WarnContext(ctx, "failed to create updateStatus request", "error", err)
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Basic "+h.cronSecret)

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		slog.WarnContext(ctx, "failed to send updateStatus request", "error", err, "monitor_id", cr.MonitorID)
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		slog.WarnContext(ctx, "updateStatus returned error",
			"status_code", resp.StatusCode,
			"monitor_id", cr.MonitorID,
		)
		return
	}

	slog.InfoContext(ctx, "notified workflows of status change",
		"monitor_id", cr.MonitorID,
		"old_status", mon.Status,
		"new_status", newStatus,
	)

	// Enrich wide event
	if holder := GetEvent(ctx); holder != nil {
		holder.Event["status_change"] = map[string]any{
			"monitor_id": cr.MonitorID,
			"old_status": mon.Status,
			"new_status": newStatus,
		}
	}
}

// buildHTTPCheckResult creates a checkResult from an HTTP ingest request.
func buildHTTPCheckResult(monitorID string, data *PingData) checkResult {
	cr := checkResult{
		MonitorID:     monitorID,
		StatusCode:    data.StatusCode,
		Latency:       data.Latency,
		CronTimestamp: data.CronTimestamp,
		Error:         data.Error,
	}
	if data.CertFingerprint != "" {
		if data.CertExpiryDays != nil {
			cr.CertExpiryDays = int(*data.CertExpiryDays)
		}
		if data.CertValid != nil {
			cr.CertValid = *data.CertValid == 1
		}
		cr.CertFingerprint = data.CertFingerprint
	}
	return cr
}

// buildTCPCheckResult creates a checkResult from a TCP ingest.
func buildTCPCheckResult(monitorID string, data *TCPData) checkResult {
	return checkResult{
		MonitorID:     monitorID,
		Latency:       data.Latency,
		CronTimestamp: data.CronTimestamp,
		Error:         data.Error,
		Message:       data.ErrorMessage,
	}
}

// buildDNSCheckResult creates a checkResult from a DNS ingest.
func buildDNSCheckResult(monitorID string, data *DNSResponse) checkResult {
	return checkResult{
		MonitorID:     monitorID,
		Latency:       data.Latency,
		CronTimestamp: data.CronTimestamp,
		Error:         data.Error,
		Message:       data.ErrorMessage,
	}
}

