import { sql } from "drizzle-orm";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { monitor } from "../monitors";
import { page } from "../pages";
import { workspace } from "../workspaces";

export const maintenance = sqliteTable("maintenance", {
  id: integer("id").primaryKey(),
  title: text("title", { length: 256 }).notNull(),
  message: text("message").notNull(),

  from: integer("from", { mode: "timestamp" }).notNull(),
  to: integer("to", { mode: "timestamp" }).notNull(),

  workspaceId: integer("workspace_id").references(() => workspace.id),
  pageId: integer("page_id").references(() => page.id, { onDelete: "cascade" }),

  createdAt: integer("created_at", { mode: "timestamp" }).default(
    sql`(strftime('%s', 'now'))`,
  ),
  updatedAt: integer("updated_at", { mode: "timestamp" }).default(
    sql`(strftime('%s', 'now'))`,
  ),
});

/**
 * @deprecated Legacy relation table - code removed, table exists but completely unused
 * All code now uses maintenancesToPageComponents table instead
 * Table will be dropped in future migration after verification period
 */
export const maintenancesToMonitors = sqliteTable(
  "maintenance_to_monitor",
  {
    maintenanceId: integer("maintenance_id")
      .notNull()
      .references(() => maintenance.id, { onDelete: "cascade" }),
    monitorId: integer("monitor_id")
      .notNull()
      .references(() => monitor.id, { onDelete: "cascade" }),

    createdAt: integer("created_at", { mode: "timestamp" }).default(
      sql`(strftime('%s', 'now'))`,
    ),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.maintenanceId, t.monitorId] }),
  }),
);

