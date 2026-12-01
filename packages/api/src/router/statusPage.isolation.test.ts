import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import { NextRequest } from "next/server";

import { db, eq, inArray } from "@openstatus/db";
import {
  maintenance,
  page,
  pageSubscriber,
  statusReport,
} from "@openstatus/db/src/schema";

import { createPageAccessToken, resolveRequestPage } from "../lib/page-access";
import {
  PASSWORD_ATTEMPT_LIMIT,
  getClientKey,
  resetPasswordFailures,
} from "../lib/page-rate-limit";
import { statusPageAppRouter } from "../status-page";
import { createInnerTRPCContext } from "../trpc";

/**
 * Guards the isolation between status pages served by one instance:
 *
 * - a host that selects a page only ever serves that page
 * - restricted pages (password, email domain) are enforced by the API itself
 * - STATUS_PAGE_ALLOWED_PAGES / STATUS_PAGE_PATH_ROUTING limit an instance
 *
 * If one of these tests fails after a merge, page data is readable by
 * visitors who must not see it. Do not relax them.
 */

const BASE_HOST = "localhost:3000";
const ALPHA_DOMAIN = "status.alpha-isolation.example.com";
const PASSWORD = "correct horse battery staple";

const slugs = {
  alpha: "isolation-alpha",
  beta: "isolation-beta",
  locked: "isolation-locked",
  members: "isolation-members",
} as const;

const ids = {} as Record<keyof typeof slugs, number>;
// One report and one maintenance per page, so "returns nothing" is meaningful
const reportIds = {} as Record<keyof typeof slugs, number>;
const maintenanceIds = {} as Record<keyof typeof slugs, number>;
const subscriberToken = crypto.randomUUID();

type CallerOptions = {
  host?: string;
  forwardedHost?: string;
  forwardedFor?: string;
  cookie?: string;
  email?: string | null;
  resHeaders?: Headers;
};

function createCaller(opts: CallerOptions = {}) {
  const headers = new Headers();
  headers.set("host", opts.host ?? BASE_HOST);
  if (opts.forwardedHost) headers.set("x-forwarded-host", opts.forwardedHost);
  if (opts.forwardedFor) headers.set("x-forwarded-for", opts.forwardedFor);
  if (opts.cookie) headers.set("cookie", opts.cookie);

  const req = new NextRequest("http://localhost:3000/api/trpc/edge", {
    headers,
  });

  const ctx = createInnerTRPCContext({
    req,
    session: null,
    resHeaders: opts.resHeaders,
    viewerSession:
      opts.email === undefined
        ? undefined
        : async () => (opts.email ? { user: { email: opts.email } } : null),
  });

  return statusPageAppRouter.createCaller(ctx);
}

// The access cookie holds a token derived from the password, set in beforeAll
let lockedCookie = "";

beforeAll(async () => {
  await db.delete(page).where(inArray(page.slug, Object.values(slugs)));

  const base = { workspaceId: 1, description: "isolation test page" };
  const rows = await db
    .insert(page)
    .values([
      {
        ...base,
        title: "Alpha",
        slug: slugs.alpha,
        customDomain: ALPHA_DOMAIN,
      },
      { ...base, title: "Beta", slug: slugs.beta, customDomain: "" },
      {
        ...base,
        title: "Locked",
        slug: slugs.locked,
        customDomain: "",
        accessType: "password",
        password: PASSWORD,
      },
      {
        ...base,
        title: "Members",
        slug: slugs.members,
        customDomain: "",
        accessType: "email-domain",
        authEmailDomains: "members.example.com",
      },
    ])
    .returning();

  for (const row of rows) {
    const key = (Object.keys(slugs) as (keyof typeof slugs)[]).find(
      (k) => slugs[k] === row.slug,
    );
    if (key) ids[key] = row.id;
  }

  lockedCookie = `secured-${slugs.locked}=${await createPageAccessToken({
    id: ids.locked,
    password: PASSWORD,
  })}`;

  for (const key of Object.keys(ids) as (keyof typeof slugs)[]) {
    const report = await db
      .insert(statusReport)
      .values({
        workspaceId: 1,
        pageId: ids[key],
        title: `Report ${key}`,
        status: "investigating",
      })
      .returning()
      .get();
    reportIds[key] = report.id;

    const window = await db
      .insert(maintenance)
      .values({
        workspaceId: 1,
        pageId: ids[key],
        title: `Maintenance ${key}`,
        message: "isolation test",
        from: new Date(Date.now() - 1000 * 60 * 60),
        to: new Date(Date.now() + 1000 * 60 * 60),
      })
      .returning()
      .get();
    maintenanceIds[key] = window.id;
  }

  await db.insert(pageSubscriber).values({
    pageId: ids.beta,
    email: "isolation-subscriber@example.com",
    token: subscriberToken,
    acceptedAt: new Date(),
    expiresAt: new Date(Date.now() + 1000 * 60 * 60),
  });
});

afterAll(async () => {
  await db
    .delete(statusReport)
    .where(inArray(statusReport.id, Object.values(reportIds)));
  await db
    .delete(maintenance)
    .where(inArray(maintenance.id, Object.values(maintenanceIds)));
  await db
    .delete(pageSubscriber)
    .where(eq(pageSubscriber.email, "isolation-subscriber@example.com"));
  await db.delete(page).where(inArray(page.slug, Object.values(slugs)));
});

afterEach(() => {
  // biome-ignore lint/performance/noDelete: env vars must be removed, not set to "undefined"
  delete process.env.STATUS_PAGE_ALLOWED_PAGES;
  // biome-ignore lint/performance/noDelete: env vars must be removed, not set to "undefined"
  delete process.env.STATUS_PAGE_PATH_ROUTING;
});

/**
 * Every data procedure, called for one slug. Report and maintenance use the
 * ids that really belong to that page, so they return data when access is
 * granted (see `readDetails`).
 */
function readAll(caller: ReturnType<typeof createCaller>, slug: string) {
  const key = (Object.keys(slugs) as (keyof typeof slugs)[]).find(
    (k) => slugs[k] === slug,
  );
  return Promise.all([
    caller.statusPage.get({ slug }),
    caller.statusPage.getLight({ slug }),
    caller.statusPage.getUptime({ slug, pageComponentIds: [] }),
    caller.statusPage.getMonitors({ slug }),
    caller.statusPage.getMonitor({ slug, id: 1 }),
    caller.statusPage.getReport({ slug, id: key ? reportIds[key] : 1 }),
    caller.statusPage.getMaintenance({
      slug,
      id: key ? maintenanceIds[key] : 1,
    }),
  ]);
}

async function readDetails(
  caller: ReturnType<typeof createCaller>,
  key: keyof typeof slugs,
) {
  const slug = slugs[key];
  const [report, window] = await Promise.all([
    caller.statusPage.getReport({ slug, id: reportIds[key] }),
    caller.statusPage.getMaintenance({ slug, id: maintenanceIds[key] }),
  ]);
  return { report: report?.title, maintenance: window?.title };
}

function expectNothing(results: unknown[]) {
  for (const result of results) {
    expect(result).toBeNull();
  }
}

describe("defaults (path routing on the base domain)", () => {
  test("public pages are served by slug", async () => {
    const caller = createCaller();
    const alpha = await caller.statusPage.get({ slug: slugs.alpha });
    const beta = await caller.statusPage.getLight({ slug: slugs.beta });

    expect(alpha?.title).toBe("Alpha");
    expect(beta?.title).toBe("Beta");
    expect(await readDetails(caller, "beta")).toEqual({
      report: "Report beta",
      maintenance: "Maintenance beta",
    });
  });

  test("an unknown slug returns nothing", async () => {
    expectNothing(await readAll(createCaller(), "isolation-does-not-exist"));
  });

  test("a request without request headers returns nothing", async () => {
    const ctx = createInnerTRPCContext({ req: undefined, session: null });
    const caller = statusPageAppRouter.createCaller(ctx);

    expect(await caller.statusPage.get({ slug: slugs.alpha })).toBeNull();
  });
});

describe("host binding", () => {
  test("a custom domain serves its own page", async () => {
    const caller = createCaller({ forwardedHost: ALPHA_DOMAIN });

    expect((await caller.statusPage.get({ slug: slugs.alpha }))?.title).toBe(
      "Alpha",
    );
    expect((await caller.statusPage.get({ slug: ALPHA_DOMAIN }))?.title).toBe(
      "Alpha",
    );
  });

  test("a custom domain does not serve another page", async () => {
    const caller = createCaller({ forwardedHost: ALPHA_DOMAIN });

    expectNothing(await readAll(caller, slugs.beta));
    expect(await caller.statusPage.getMeta({ slug: slugs.beta })).toBeNull();
  });

  test("a subdomain does not serve another page", async () => {
    const caller = createCaller({ host: `${slugs.beta}.localhost:3000` });

    expect((await caller.statusPage.get({ slug: slugs.beta }))?.title).toBe(
      "Beta",
    );
    expectNothing(await readAll(caller, slugs.alpha));
  });

  test("the forwarded host wins over the host header", async () => {
    const caller = createCaller({
      host: BASE_HOST,
      forwardedHost: ALPHA_DOMAIN,
    });

    expectNothing(await readAll(caller, slugs.beta));
  });

  test("an out of reach page looks like a missing page", async () => {
    const caller = createCaller({ forwardedHost: ALPHA_DOMAIN });

    const outOfReach = await caller.statusPage
      .verifyPassword({ slug: slugs.locked, password: PASSWORD })
      .catch((e) => e.message);
    const missing = await caller.statusPage
      .verifyPassword({ slug: "isolation-does-not-exist", password: PASSWORD })
      .catch((e) => e.message);

    expect(outOfReach).toBe("Page not found");
    expect(outOfReach).toBe(missing);
  });

  test("token procedures are bound to the host as well", async () => {
    const onBase = createCaller();
    const onAlpha = createCaller({ forwardedHost: ALPHA_DOMAIN });
    const input = { token: subscriberToken, domain: slugs.beta };

    expect(
      (await onBase.statusPage.getSubscriberByToken(input))?.pageName,
    ).toBe("Beta");
    expect(await onAlpha.statusPage.getSubscriberByToken(input)).toBeNull();
    expect(await onAlpha.statusPage.unsubscribe(input)).toBeNull();
  });
});

describe("password protected pages", () => {
  test("data procedures return nothing without the cookie", async () => {
    expectNothing(await readAll(createCaller(), slugs.locked));
  });

  test("data procedures return nothing with a wrong cookie", async () => {
    const caller = createCaller({
      cookie: `secured-${slugs.locked}=not-the-password`,
    });

    expectNothing(await readAll(caller, slugs.locked));
  });

  test("subscribing is refused without the cookie", async () => {
    const result = await createCaller()
      .statusPage.subscribe({
        slug: slugs.locked,
        email: "isolation-subscriber@example.com",
      })
      .catch((e) => e.message);

    expect(result).toBe("Page not found");
  });

  test("data is served with a valid cookie", async () => {
    const caller = createCaller({ cookie: lockedCookie });

    expect((await caller.statusPage.get({ slug: slugs.locked }))?.title).toBe(
      "Locked",
    );
    expect(
      (await caller.statusPage.getLight({ slug: slugs.locked }))?.title,
    ).toBe("Locked");
    expect(await readDetails(caller, "locked")).toEqual({
      report: "Report locked",
      maintenance: "Maintenance locked",
    });
  });

  test("the cookie of one page does not open another", async () => {
    const tokenOfLocked = lockedCookie.split("=")[1];
    const caller = createCaller({
      cookie: `secured-${slugs.alpha}=${tokenOfLocked}`,
    });

    expectNothing(await readAll(caller, slugs.locked));
  });

  test("the password itself is not accepted as the cookie", async () => {
    const caller = createCaller({
      cookie: `secured-${slugs.locked}=${encodeURIComponent(PASSWORD)}`,
    });

    expectNothing(await readAll(caller, slugs.locked));
  });

  test("the token is bound to the page and to the password", async () => {
    const token = await createPageAccessToken({
      id: ids.locked,
      password: PASSWORD,
    });

    expect(token).toMatch(/^v1\.[0-9a-f]{64}$/);
    expect(token).not.toContain(PASSWORD);
    expect(
      await createPageAccessToken({ id: ids.alpha, password: PASSWORD }),
    ).not.toBe(token);
    expect(
      await createPageAccessToken({ id: ids.locked, password: "changed" }),
    ).not.toBe(token);
    expect(
      await createPageAccessToken({ id: ids.locked, password: null }),
    ).toBeNull();
  });

  test("a correct password hands out the cookie, not readable by scripts", async () => {
    const resHeaders = new Headers();
    const caller = createCaller({ resHeaders });

    await caller.statusPage.verifyPassword({
      slug: slugs.locked,
      password: PASSWORD,
    });

    const setCookie = resHeaders.get("set-cookie") ?? "";
    expect(setCookie.startsWith(`${lockedCookie};`)).toBe(true);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).not.toContain(encodeURIComponent(PASSWORD));

    const failed = new Headers();
    await createCaller({ resHeaders: failed })
      .statusPage.verifyPassword({ slug: slugs.locked, password: "no" })
      .catch(() => null);
    expect(failed.get("set-cookie")).toBeNull();
  });

  test("the password cannot be checked with a query", async () => {
    const procedures = Object.keys(statusPageAppRouter._def.procedures);

    expect(procedures).toContain("statusPage.verifyPassword");
    expect(procedures).not.toContain("statusPage.verifyPasswordQuery");
  });

  test("attempts are counted against the address the proxy reports", () => {
    const key = (headers: Record<string, string>) =>
      getClientKey(new Headers(headers));

    expect(key({ "x-forwarded-for": "203.0.113.5" })).toBe("203.0.113.5");
    // Leading entries are client controlled
    expect(key({ "x-forwarded-for": "1.2.3.4, 5.6.7.8, 203.0.113.5" })).toBe(
      "203.0.113.5",
    );
    expect(
      key({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "203.0.113.6" }),
    ).toBe("203.0.113.6");
    expect(key({})).toBe("direct");
    expect(PASSWORD_ATTEMPT_LIMIT.MAX_FAILURES_SHARED).toBeGreaterThan(
      PASSWORD_ATTEMPT_LIMIT.MAX_FAILURES,
    );
  });

  test("wrong passwords are limited per client and page", async () => {
    resetPasswordFailures();
    const attacker = createCaller({ forwardedFor: "203.0.113.50" });
    const guess = (password: string) =>
      attacker.statusPage
        .verifyPassword({ slug: slugs.locked, password })
        .catch((e) => e.message);

    for (let i = 0; i < PASSWORD_ATTEMPT_LIMIT.MAX_FAILURES; i++) {
      expect(await guess(`guess-${i}`)).toBe("Invalid password");
    }

    // Blocked now, also for the right password: no oracle while blocked
    expect(await guess("one-more")).toContain("Too many attempts");
    expect(await guess(PASSWORD)).toContain("Too many attempts");

    // A header the client can set itself does not give it a fresh counter:
    // the proxy appends the real address as the last entry
    const spoofing = createCaller({
      forwardedFor: "198.51.100.200, 203.0.113.50",
    });
    expect(
      await spoofing.statusPage
        .verifyPassword({ slug: slugs.locked, password: PASSWORD })
        .catch((e) => e.message),
    ).toContain("Too many attempts");

    // Another client is not affected
    expect(
      await createCaller({
        forwardedFor: "203.0.113.51",
      }).statusPage.verifyPassword({ slug: slugs.locked, password: PASSWORD }),
    ).toBe(true);

    resetPasswordFailures();
  });

  test("the login screen can load the page meta and verify a password", async () => {
    const caller = createCaller();
    const meta = await caller.statusPage.getMeta({ slug: slugs.locked });

    expect(meta?.accessType).toBe("password");
    expect(meta?.title).toBe("Locked");
    expect(Object.keys(meta ?? {})).not.toContain("password");
    expect(
      await caller.statusPage.verifyPassword({
        slug: slugs.locked,
        password: PASSWORD,
      }),
    ).toBe(true);
    await expect(
      caller.statusPage.verifyPassword({ slug: slugs.locked, password: "no" }),
    ).rejects.toThrow("Invalid password");
  });
});

describe("email domain pages", () => {
  test("data procedures return nothing without a session", async () => {
    expectNothing(await readAll(createCaller(), slugs.members));
    expectNothing(await readAll(createCaller({ email: null }), slugs.members));
  });

  test("data procedures return nothing for another email domain", async () => {
    const caller = createCaller({ email: "someone@other.example.com" });

    expectNothing(await readAll(caller, slugs.members));
  });

  test("data is served for an allowed email domain", async () => {
    const caller = createCaller({ email: "someone@members.example.com" });

    expect((await caller.statusPage.get({ slug: slugs.members }))?.title).toBe(
      "Members",
    );
    expect(await readDetails(caller, "members")).toEqual({
      report: "Report members",
      maintenance: "Maintenance members",
    });
  });

  test("the session is not looked up for public pages", async () => {
    let lookups = 0;
    const req = new NextRequest("http://localhost:3000/api/trpc/edge", {
      headers: { host: BASE_HOST },
    });
    const caller = statusPageAppRouter.createCaller(
      createInnerTRPCContext({
        req,
        session: null,
        viewerSession: async () => {
          lookups++;
          return null;
        },
      }),
    );

    await caller.statusPage.get({ slug: slugs.alpha });
    expect(lookups).toBe(0);

    await caller.statusPage.get({ slug: slugs.members });
    expect(lookups).toBe(1);
  });
});

describe("STATUS_PAGE_ALLOWED_PAGES", () => {
  test("only listed pages are served by the API", async () => {
    process.env.STATUS_PAGE_ALLOWED_PAGES = ` ${slugs.alpha} , `;
    const caller = createCaller();

    expect((await caller.statusPage.get({ slug: slugs.alpha }))?.title).toBe(
      "Alpha",
    );
    expectNothing(await readAll(caller, slugs.beta));
    expect(await caller.statusPage.getMeta({ slug: slugs.beta })).toBeNull();
  });

  test("a page can be listed by its custom domain", async () => {
    process.env.STATUS_PAGE_ALLOWED_PAGES = ALPHA_DOMAIN;
    const caller = createCaller({ forwardedHost: ALPHA_DOMAIN });

    expect((await caller.statusPage.get({ slug: slugs.alpha }))?.title).toBe(
      "Alpha",
    );
  });

  test("only listed pages are served as HTML", async () => {
    process.env.STATUS_PAGE_ALLOWED_PAGES = slugs.alpha;

    const listed = await resolveRequestPage({
      host: BASE_HOST,
      pathname: `/${slugs.alpha}`,
    });
    const unlisted = await resolveRequestPage({
      host: BASE_HOST,
      pathname: `/${slugs.beta}/events`,
    });
    const unlistedHost = await resolveRequestPage({
      host: `${slugs.beta}.localhost:3000`,
      pathname: "/",
    });

    expect(listed.denied).toBe(false);
    expect(listed.page?.id).toBe(ids.alpha);
    expect(unlisted.denied).toBe(true);
    expect(unlistedHost.denied).toBe(true);
  });
});

describe("STATUS_PAGE_PATH_ROUTING=false", () => {
  test("the base domain serves nothing through the API", async () => {
    process.env.STATUS_PAGE_PATH_ROUTING = "false";

    expectNothing(await readAll(createCaller(), slugs.alpha));
    expect(
      await createCaller().statusPage.getMeta({ slug: slugs.alpha }),
    ).toBeNull();
  });

  test("the base domain serves nothing as HTML", async () => {
    process.env.STATUS_PAGE_PATH_ROUTING = "false";

    const bySlug = await resolveRequestPage({
      host: BASE_HOST,
      pathname: `/${slugs.alpha}`,
    });
    const root = await resolveRequestPage({ host: BASE_HOST, pathname: "/" });

    expect(bySlug.denied).toBe(true);
    expect(root.denied).toBe(true);
  });

  test("a host that selects a page still serves it", async () => {
    process.env.STATUS_PAGE_PATH_ROUTING = "false";
    const caller = createCaller({ forwardedHost: ALPHA_DOMAIN });

    expect((await caller.statusPage.get({ slug: slugs.alpha }))?.title).toBe(
      "Alpha",
    );
    expectNothing(await readAll(caller, slugs.beta));

    const html = await resolveRequestPage({
      host: ALPHA_DOMAIN,
      pathname: "/events",
    });
    expect(html.denied).toBe(false);
    expect(html.mode).toBe("hostname");
    expect(html.page?.id).toBe(ids.alpha);
  });
});

describe("HTML requests on a host that selects no page", () => {
  test("fall back to the page in the path, so access control still applies", async () => {
    // e.g. the instance is reached by IP address or by an unknown hostname
    for (const host of ["203.0.113.10:3000", "unknown.host.example.com"]) {
      const result = await resolveRequestPage({
        host,
        pathname: `/${slugs.locked}`,
      });

      expect(result.mode).toBe("pathname");
      expect(result.page?.id).toBe(ids.locked);
      expect(result.page?.accessType).toBe("password");
    }
  });
});
