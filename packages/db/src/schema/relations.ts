import { relations } from "drizzle-orm";

import { apiKey } from "./api-keys";
import { incidentTable } from "./incidents";
import { invitation } from "./invitations";
import { maintenance, maintenancesToMonitors } from "./maintenances";
import { monitor, monitorsToPages } from "./monitors";
import { monitorGroup } from "./monitor_groups";
import { monitorStatusTable } from "./monitor_status";
import { monitorTag, monitorTagsToMonitors } from "./monitor_tags";
import { notification, notificationsToMonitors } from "./notifications";
import {
  maintenancesToPageComponents,
  pageComponent,
  statusReportsToPageComponents,
} from "./page_components";
import { pageComponentGroup } from "./page_component_groups";
import { page } from "./pages";
import { pageSubscriber } from "./page_subscribers";
import {
  privateLocation,
  privateLocationToMonitors,
} from "./private_locations";
import {
  monitorsToStatusReport,
  statusReport,
  statusReportUpdate,
} from "./status_reports";
import { user, usersToWorkspaces } from "./users";
import { workspace } from "./workspaces";

// --- Page relations ---

export const pageRelations = relations(page, ({ many, one }) => ({
  monitorsToPages: many(monitorsToPages),
  maintenances: many(maintenance),
  statusReports: many(statusReport),
  workspace: one(workspace, {
    fields: [page.workspaceId],
    references: [workspace.id],
  }),
  pageSubscribers: many(pageSubscriber),
  pageComponents: many(pageComponent),
  pageComponentGroups: many(pageComponentGroup),
}));

// --- Workspace relations ---

export const workspaceRelations = relations(workspace, ({ many }) => ({
  usersToWorkspaces: many(usersToWorkspaces),
  pages: many(page),
  monitors: many(monitor),
  notifications: many(notification),
  // TODO: add checks or monitorRuns
}));

// --- Incident relations ---

export const incidentRelations = relations(incidentTable, ({ one }) => ({
  monitor: one(monitor, {
    fields: [incidentTable.monitorId],
    references: [monitor.id],
  }),
  workspace: one(workspace, {
    fields: [incidentTable.workspaceId],
    references: [workspace.id],
  }),
  acknowledgedByUser: one(user, {
    fields: [incidentTable.acknowledgedBy],
    references: [user.id],
  }),
  resolvedByUser: one(user, {
    fields: [incidentTable.resolvedBy],
    references: [user.id],
  }),
}));

// --- Monitor relations ---

export const monitorRelation = relations(monitor, ({ one, many }) => ({
  monitorsToPages: many(monitorsToPages),
  monitorsToStatusReports: many(monitorsToStatusReport),
  monitorTagsToMonitors: many(monitorTagsToMonitors),
  workspace: one(workspace, {
    fields: [monitor.workspaceId],
    references: [workspace.id],
  }),
  monitorsToNotifications: many(notificationsToMonitors),
  maintenancesToMonitors: many(maintenancesToMonitors),
  incidents: many(incidentTable),
  monitorStatus: many(monitorStatusTable),
  privateLocationToMonitors: many(privateLocationToMonitors),
}));

export const monitorsToPagesRelation = relations(
  monitorsToPages,
  ({ one }) => ({
    monitor: one(monitor, {
      fields: [monitorsToPages.monitorId],
      references: [monitor.id],
    }),
    page: one(page, {
      fields: [monitorsToPages.pageId],
      references: [page.id],
    }),
    monitorGroup: one(monitorGroup, {
      fields: [monitorsToPages.monitorGroupId],
      references: [monitorGroup.id],
    }),
  }),
);

// --- Maintenance relations ---

export const maintenancesToMonitorsRelations = relations(
  maintenancesToMonitors,
  ({ one }) => ({
    monitor: one(monitor, {
      fields: [maintenancesToMonitors.monitorId],
      references: [monitor.id],
    }),
    maintenance: one(maintenance, {
      fields: [maintenancesToMonitors.maintenanceId],
      references: [maintenance.id],
    }),
  }),
);

export const maintenanceRelations = relations(maintenance, ({ one, many }) => ({
  // Legacy relation - code removed, kept for type compatibility only
  maintenancesToMonitors: many(maintenancesToMonitors),
  // Primary relation using pageComponents architecture
  maintenancesToPageComponents: many(maintenancesToPageComponents),
  page: one(page, {
    fields: [maintenance.pageId],
    references: [page.id],
  }),
  workspace: one(workspace, {
    fields: [maintenance.workspaceId],
    references: [workspace.id],
  }),
}));

// --- Status report relations ---

export const StatusReportRelations = relations(
  statusReport,
  ({ one, many }) => ({
    // Legacy relation - code removed, kept for type compatibility only
    monitorsToStatusReports: many(monitorsToStatusReport),
    // Primary relation using pageComponents architecture
    statusReportsToPageComponents: many(statusReportsToPageComponents),
    page: one(page, {
      fields: [statusReport.pageId],
      references: [page.id],
    }),
    statusReportUpdates: many(statusReportUpdate),
    workspace: one(workspace, {
      fields: [statusReport.workspaceId],
      references: [workspace.id],
    }),
  }),
);

export const statusReportUpdateRelations = relations(
  statusReportUpdate,
  ({ one }) => ({
    statusReport: one(statusReport, {
      fields: [statusReportUpdate.statusReportId],
      references: [statusReport.id],
    }),
  }),
);

export const monitorsToStatusReportRelations = relations(
  monitorsToStatusReport,
  ({ one }) => ({
    monitor: one(monitor, {
      fields: [monitorsToStatusReport.monitorId],
      references: [monitor.id],
    }),
    statusReport: one(statusReport, {
      fields: [monitorsToStatusReport.statusReportId],
      references: [statusReport.id],
    }),
  }),
);

// --- Notification relations ---

export const notificationsToMonitorsRelation = relations(
  notificationsToMonitors,
  ({ one }) => ({
    monitor: one(monitor, {
      fields: [notificationsToMonitors.monitorId],
      references: [monitor.id],
    }),
    notification: one(notification, {
      fields: [notificationsToMonitors.notificationId],
      references: [notification.id],
    }),
  }),
);

export const notificationRelations = relations(
  notification,
  ({ one, many }) => ({
    workspace: one(workspace, {
      fields: [notification.workspaceId],
      references: [workspace.id],
    }),
    monitor: many(notificationsToMonitors),
  }),
);

// --- Page component relations ---

export const pageComponentRelations = relations(
  pageComponent,
  ({ one, many }) => ({
    workspace: one(workspace, {
      fields: [pageComponent.workspaceId],
      references: [workspace.id],
    }),
    page: one(page, {
      fields: [pageComponent.pageId],
      references: [page.id],
    }),
    monitor: one(monitor, {
      fields: [pageComponent.monitorId],
      references: [monitor.id],
    }),
    group: one(pageComponentGroup, {
      fields: [pageComponent.groupId],
      references: [pageComponentGroup.id],
    }),
    statusReportsToPageComponents: many(statusReportsToPageComponents),
    maintenancesToPageComponents: many(maintenancesToPageComponents),
  }),
);

export const maintenancesToPageComponentsRelations = relations(
  maintenancesToPageComponents,
  ({ one }) => ({
    maintenance: one(maintenance, {
      fields: [maintenancesToPageComponents.maintenanceId],
      references: [maintenance.id],
    }),
    pageComponent: one(pageComponent, {
      fields: [maintenancesToPageComponents.pageComponentId],
      references: [pageComponent.id],
    }),
  }),
);

export const statusReportsToPageComponentsRelations = relations(
  statusReportsToPageComponents,
  ({ one }) => ({
    statusReport: one(statusReport, {
      fields: [statusReportsToPageComponents.statusReportId],
      references: [statusReport.id],
    }),
    pageComponent: one(pageComponent, {
      fields: [statusReportsToPageComponents.pageComponentId],
      references: [pageComponent.id],
    }),
  }),
);

// --- Page component group relations ---

export const pageComponentGroupRelations = relations(
  pageComponentGroup,
  ({ one, many }) => ({
    workspace: one(workspace, {
      fields: [pageComponentGroup.workspaceId],
      references: [workspace.id],
    }),
    page: one(page, {
      fields: [pageComponentGroup.pageId],
      references: [page.id],
    }),
    pageComponents: many(pageComponent),
  }),
);

// --- Page subscriber relations ---

export const pageSubscriberRelation = relations(pageSubscriber, ({ one }) => ({
  page: one(page, {
    fields: [pageSubscriber.pageId],
    references: [page.id],
  }),
}));

// --- Monitor tag relations ---

export const monitorTagsToMonitorsRelation = relations(
  monitorTagsToMonitors,
  ({ one }) => ({
    monitor: one(monitor, {
      fields: [monitorTagsToMonitors.monitorId],
      references: [monitor.id],
    }),
    monitorTag: one(monitorTag, {
      fields: [monitorTagsToMonitors.monitorTagId],
      references: [monitorTag.id],
    }),
  }),
);

export const monitorTagRelations = relations(monitorTag, ({ one, many }) => ({
  monitor: many(monitorTagsToMonitors),
  workspace: one(workspace, {
    fields: [monitorTag.workspaceId],
    references: [workspace.id],
  }),
}));

// --- Monitor status relations ---

export const monitorStatusRelations = relations(
  monitorStatusTable,
  ({ one }) => ({
    monitor: one(monitor, {
      fields: [monitorStatusTable.monitorId],
      references: [monitor.id],
    }),
  }),
);

// --- User relations ---

export const userRelations = relations(user, ({ many }) => ({
  usersToWorkspaces: many(usersToWorkspaces),
}));

export const usersToWorkspaceRelations = relations(
  usersToWorkspaces,
  ({ one }) => ({
    workspace: one(workspace, {
      fields: [usersToWorkspaces.workspaceId],
      references: [workspace.id],
    }),
    user: one(user, {
      fields: [usersToWorkspaces.userId],
      references: [user.id],
    }),
  }),
);

// --- Invitation relations ---

export const invitationRelations = relations(invitation, ({ one }) => ({
  workspace: one(workspace, {
    fields: [invitation.workspaceId],
    references: [workspace.id],
  }),
}));

// --- API key relations ---

export const apiKeyRelations = relations(apiKey, ({ one }) => ({
  workspace: one(workspace, {
    fields: [apiKey.workspaceId],
    references: [workspace.id],
  }),
  createdBy: one(user, {
    fields: [apiKey.createdById],
    references: [user.id],
  }),
}));

// --- Private location relations ---

export const privateLocationRelation = relations(
  privateLocation,
  ({ many, one }) => ({
    privateLocationToMonitors: many(privateLocationToMonitors),
    workspace: one(workspace, {
      fields: [privateLocation.workspaceId],
      references: [workspace.id],
    }),
  }),
);

export const privateLocationToMonitorsRelation = relations(
  privateLocationToMonitors,
  ({ one }) => ({
    privateLocation: one(privateLocation, {
      fields: [privateLocationToMonitors.privateLocationId],
      references: [privateLocation.id],
    }),
    monitor: one(monitor, {
      fields: [privateLocationToMonitors.monitorId],
      references: [monitor.id],
    }),
  }),
);
