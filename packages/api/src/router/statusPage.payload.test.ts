import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { db, eq } from "@openstatus/db";
import {
  incidentTable,
  monitor,
  page,
  pageComponent,
} from "@openstatus/db/src/schema";

import { statusPageAppRouter } from "../status-page";
import { createInnerTRPCContext } from "../trpc";

/**
 * The public payload of a status page must only carry what the page renders.
 * Monitor configuration (target URL, request, assertions, timing) and
 * workspace internals must never show up here.
 */

const slug = "payload-test-page";
const TARGET_URL = "https://internal-health.example.com/deep";
const SCREENSHOT_URL = "https://shots.example.com/payload-test-incident.png";
const ASSERTIONS = '[{"type":"status","compare":"eq","target":200}]';

let monitorId: number;
let pageId: number;

beforeAll(async () => {
  await db.delete(page).where(eq(page.slug, slug));

  const _monitor = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      active: true,
      public: true,
      name: "payload-test-internal-name",
      externalName: "API",
      description: "payload test monitor",
      url: TARGET_URL,
      method: "POST",
      headers: '[{"key":"authorization","value":"payload-test-header"}]',
      body: "payload-test-body",
      assertions: ASSERTIONS,
      periodicity: "10m",
      regions: "ams",
    })
    .returning()
    .get();
  monitorId = _monitor.id;

  const _page = await db
    .insert(page)
    .values({
      workspaceId: 1,
      title: "Payload Test",
      description: "payload test page",
      slug,
      customDomain: "",
    })
    .returning()
    .get();
  pageId = _page.id;

  await db.insert(pageComponent).values({
    workspaceId: 1,
    pageId,
    type: "monitor",
    monitorId,
    name: "API",
    order: 0,
  });

  // An open incident, so the incident shape is part of the payload
  await db.insert(incidentTable).values({
    workspaceId: 1,
    monitorId,
    startedAt: new Date(Date.now() - 60 * 60 * 1000),
    incidentScreenshotUrl: SCREENSHOT_URL,
  });
});

afterAll(async () => {
  await db.delete(incidentTable).where(eq(incidentTable.monitorId, monitorId));
  await db.delete(pageComponent).where(eq(pageComponent.pageId, pageId));
  await db.delete(page).where(eq(page.id, pageId));
  await db.delete(monitor).where(eq(monitor.id, monitorId));
});

const FORBIDDEN_KEYS = [
  "url",
  "body",
  "headers",
  "method",
  "assertions",
  "timeout",
  "degradedAfter",
  "retry",
  "followRedirects",
  "ignoreTls",
  "otelEndpoint",
  "otelHeaders",
  "password",
  // incidents: who handled them and screenshots of the monitored target
  "acknowledgedBy",
  "resolvedBy",
  "incidentScreenshotUrl",
  "recoveryScreenshotUrl",
];

const PUBLIC_MONITOR_KEYS = [
  "active",
  "createdAt",
  "deletedAt",
  "description",
  "externalName",
  "id",
  "jobType",
  "name",
  "periodicity",
  "public",
  "regions",
  "status",
  "updatedAt",
];

function createCaller() {
  const req = new NextRequest("http://localhost:3000/api/trpc/edge", {
    headers: { host: "localhost:3000" },
  });
  return statusPageAppRouter.createCaller(
    createInnerTRPCContext({ req, session: null }),
  );
}

function collectKeys(value: unknown, keys = new Set<string>()) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
  } else if (value && typeof value === "object" && !(value instanceof Date)) {
    for (const [key, child] of Object.entries(value)) {
      keys.add(key);
      collectKeys(child, keys);
    }
  }
  return keys;
}

function expectNoForbiddenKeys(payload: unknown) {
  const keys = collectKeys(payload);
  for (const key of FORBIDDEN_KEYS) {
    expect(keys.has(key)).toBe(false);
  }

  // The values must not travel under another key either
  const serialized = JSON.stringify(payload);
  for (const value of [
    TARGET_URL,
    "payload-test-header",
    "payload-test-body",
    "payload-test-internal-name",
    SCREENSHOT_URL,
  ]) {
    expect(serialized).not.toContain(value);
  }
}

describe("public status page payload", () => {
  test("get: page and monitor key sets", async () => {
    const page = await createCaller().statusPage.get({ slug });
    if (!page) throw new Error("test page not found");

    expect(page.monitors.length).toBeGreaterThan(0);
    // The open incident is part of the payload, in its public shape
    expect(collectKeys(page).has("startedAt")).toBe(true);
    expectNoForbiddenKeys(page);
    expect(Object.keys(page)).not.toContain("workspaceId");

    for (const monitor of page.monitors) {
      expect(Object.keys(monitor).sort()).toEqual(
        [
          ...PUBLIC_MONITOR_KEYS,
          "groupOrder",
          "monitorGroupId",
          "order",
        ].sort(),
      );
    }

    const componentMonitors = [
      ...page.pageComponents.map((c) => c.monitor),
      ...page.trackers.flatMap((t) =>
        t.type === "component"
          ? [t.component.monitor]
          : t.components.map((c) => c.monitor),
      ),
    ].filter((m) => m !== null && m !== undefined);

    expect(componentMonitors.length).toBeGreaterThan(0);
    for (const monitor of componentMonitors) {
      expect(Object.keys(monitor).sort()).toEqual(
        [...PUBLIC_MONITOR_KEYS, "incidents"].sort(),
      );
    }
  });

  test("getLight: page and monitor key sets", async () => {
    const page = await createCaller().statusPage.getLight({ slug });
    if (!page) throw new Error("test page not found");

    expect(page.monitors.length).toBeGreaterThan(0);
    expectNoForbiddenKeys(page);
    expect(Object.keys(page)).not.toContain("workspaceId");
    expect(Object.keys(page)).not.toContain("id");

    for (const monitor of page.monitors) {
      expect(Object.keys(monitor).sort()).toEqual(PUBLIC_MONITOR_KEYS);
    }
  });

  test("getUptime carries no monitor configuration", async () => {
    const caller = createCaller();
    const page = await caller.statusPage.get({ slug });
    const uptime = await caller.statusPage.getUptime({
      slug,
      pageComponentIds: (page?.pageComponents ?? []).map((c) => String(c.id)),
      barType: "manual",
    });

    expect(uptime?.length).toBeGreaterThan(0);
    expectNoForbiddenKeys(
      (uptime ?? []).map(({ data: _data, ...component }) => component),
    );
  });
});
