package server

import (
	"context"
	"strconv"

	"connectrpc.com/connect"
	"github.com/openstatushq/openstatus/apps/private-location/internal/tinybird"
	private_locationv1 "github.com/openstatushq/openstatus/apps/private-location/proto/private_location/v1"
)

type EventHolder struct {
	Event map[string]any
}

type PingData struct {
	ID            string `json:"id"`
	WorkspaceID   string `json:"workspaceId"`
	MonitorID     string `json:"monitorId"`
	URL           string `json:"url"`
	Method        string `json:"method"`
	Region        string `json:"region"`
	Message       string `json:"message,omitempty"`
	Timing        string `json:"timing,omitempty"`
	Headers       string `json:"headers,omitempty"`
	Assertions    string `json:"assertions"`
	Body          string `json:"body,omitempty"`
	Trigger       string `json:"trigger,omitempty"`
	RequestStatus   string `json:"requestStatus,omitempty"`
	Latency         int64  `json:"latency"`
	CronTimestamp   int64  `json:"cronTimestamp"`
	Timestamp       int64  `json:"timestamp"`
	StatusCode      int    `json:"statusCode,omitempty"`
	Error           uint8  `json:"error"`
	CertExpiryDays  *int32 `json:"certExpiryDays,omitempty"`
	CertValid       *int8  `json:"certValid,omitempty"`
	CertIssuer      string `json:"certIssuer,omitempty"`
	CertExpiresAt   *int64 `json:"certExpiresAt,omitempty"`
	CertFingerprint string `json:"certFingerprint,omitempty"`
	CertError       string `json:"certError,omitempty"`
}

func (h *privateLocationHandler) IngestHTTP(ctx context.Context, req *connect.Request[private_locationv1.IngestHTTPRequest]) (*connect.Response[private_locationv1.IngestHTTPResponse], error) {
	token := req.Header().Get("openstatus-token")
	if token == "" {
		return nil, connect.NewError(connect.CodeUnauthenticated, ErrMissingToken)
	}

	if err := ValidateIngestHTTPRequest(req.Msg); err != nil {
		return nil, NewValidationError(err)
	}

	ic, err := h.getIngestContext(ctx, token, req.Msg.MonitorId)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}

	// Enrich wide event with business context
	if holder := GetEvent(ctx); holder != nil {
		holder.Event["private_location"] = map[string]any{
			"monitor_id":   req.Msg.MonitorId,
			"workspace_id": ic.Monitor.WorkspaceID,
			"region_id":    ic.Region.ID,
			"datasource":   tinybird.DatasourceHTTP,
		}
	}

	data := PingData{
		ID:            req.Msg.Id,
		Latency:       req.Msg.Latency,
		StatusCode:    int(req.Msg.StatusCode),
		MonitorID:     req.Msg.MonitorId,
		Region:        strconv.Itoa(ic.Region.ID),
		WorkspaceID:   strconv.Itoa(ic.Monitor.WorkspaceID),
		Timestamp:     req.Msg.Timestamp,
		CronTimestamp: req.Msg.CronTimestamp,
		URL:           ic.Monitor.URL,
		Method:        ic.Monitor.Method,
		Timing:        req.Msg.Timing,
		Headers:       req.Msg.Headers,
		Body:          req.Msg.Body,
		Trigger:       "cron",
		RequestStatus: req.Msg.RequestStatus,
		Assertions:      ic.Monitor.Assertions.String,
	}

	// Only populate cert fields when actual cert data was collected.
	// Proto3 zero defaults (certValid=0, certExpiryDays=0) would otherwise
	// be sent to Tinybird as "untrusted cert expiring today" false positives.
	if fp := req.Msg.GetCertFingerprint(); fp != "" {
		expiryDays := req.Msg.GetCertExpiryDays()
		certValid := int8(req.Msg.GetCertValid())
		expiresAt := req.Msg.GetCertExpiresAt()
		data.CertExpiryDays = &expiryDays
		data.CertValid = &certValid
		data.CertIssuer = req.Msg.GetCertIssuer()
		data.CertExpiresAt = &expiresAt
		data.CertFingerprint = fp
		data.CertError = req.Msg.GetCertError()
	}

	h.sendEventAndUpdateLastSeen(ctx, data, tinybird.DatasourceHTTP, ic.Region.ID)

	cr := buildHTTPCheckResult(req.Msg.MonitorId, &data)
	h.notifyStatusChange(ctx, cr, ic.Monitor)

	return connect.NewResponse(&private_locationv1.IngestHTTPResponse{}), nil
}
