import { db, sql } from "@openstatus/db";
import { page } from "@openstatus/db/src/schema";

import { createProtectedCookieKey } from "./page-cookie";
import { getEffectiveHost, resolvePageKey } from "./page-host";

export type PageRow = typeof page.$inferSelect;

type ViewerSession = {
  user?: { email?: string | null } | null;
} | null;

/**
 * `STATUS_PAGE_ALLOWED_PAGES`: comma separated slugs or custom domains this
 * instance is allowed to serve. Unset or empty means every page.
 */
export function getAllowedPages() {
  const raw = process.env.STATUS_PAGE_ALLOWED_PAGES;
  if (!raw) return null;
  const entries = raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return entries.length > 0 ? entries : null;
}

/**
 * `STATUS_PAGE_PATH_ROUTING`: when `false`, pages are only served on a host
 * that resolves to them (subdomain or custom domain), never by path.
 */
export function isPathRoutingEnabled() {
  return process.env.STATUS_PAGE_PATH_ROUTING?.trim().toLowerCase() !== "false";
}

export function isPageAllowed(_page: Pick<PageRow, "slug" | "customDomain">) {
  const allowed = getAllowedPages();
  if (!allowed) return true;
  if (allowed.includes(_page.slug.toLowerCase())) return true;
  const customDomain = _page.customDomain?.toLowerCase();
  return Boolean(customDomain && allowed.includes(customDomain));
}

export async function findPageByKey(key?: string | null) {
  const value = key?.toLowerCase();
  if (!value) return null;
  const _page = await db
    .select()
    .from(page)
    .where(
      sql`lower(${page.slug}) = ${value} OR lower(${page.customDomain}) = ${value}`,
    )
    .get();
  return _page ?? null;
}

function matchesKey(_page: PageRow, key: string) {
  return (
    _page.slug.toLowerCase() === key ||
    (Boolean(_page.customDomain) && _page.customDomain.toLowerCase() === key)
  );
}

export type RequestPage = {
  mode: "hostname" | "pathname";
  key: string;
  page: PageRow | null;
  /** The request must be answered with "not found". */
  denied: boolean;
};

/**
 * Resolves the page an HTML request is addressed to and whether this
 * instance may serve it at all (allowlist and path routing switch). Access
 * control (password, email domain) is a separate step.
 */
export async function resolveRequestPage({
  host,
  pathname,
}: {
  host?: string | null;
  pathname: string;
}): Promise<RequestPage> {
  const hostKey = resolvePageKey({ host, pathname });

  if (hostKey.mode === "hostname") {
    const hostPage = await findPageByKey(hostKey.key);
    if (hostPage) {
      return {
        mode: "hostname",
        key: hostKey.key,
        page: hostPage,
        denied: !isPageAllowed(hostPage),
      };
    }
  }

  // The host does not select a page: the first path segment does.
  const key = pathname.split("/")[1]?.toLowerCase() ?? "";

  if (!isPathRoutingEnabled()) {
    return { mode: "pathname", key, page: null, denied: true };
  }

  const pathPage = await findPageByKey(key);

  return {
    mode: "pathname",
    key,
    page: pathPage,
    denied: pathPage ? !isPageAllowed(pathPage) : false,
  };
}

/**
 * Resolves the page an API call asks for and binds it to the request: on a
 * host that selects a page only that page is served, and the allowlist and
 * path routing switch apply exactly like for HTML requests.
 *
 * Returns `null` whenever the page must not be served, so callers answer the
 * same way as for a page that does not exist.
 */
export async function resolveApiPage({
  headers,
  slug,
}: {
  headers?: Headers | null;
  slug?: string | null;
}): Promise<PageRow | null> {
  if (!headers) return null;

  const host = getEffectiveHost(headers);
  if (!host) return null;

  const target = await findPageByKey(slug);
  if (!target) return null;

  const hostKey = resolvePageKey({ host });
  let bound = false;

  if (hostKey.mode === "hostname") {
    const hostPage = matchesKey(target, hostKey.key)
      ? target
      : await findPageByKey(hostKey.key);
    if (hostPage) {
      if (hostPage.id !== target.id) return null;
      bound = true;
    }
  }

  if (!bound && !isPathRoutingEnabled()) return null;
  if (!isPageAllowed(target)) return null;

  return target;
}

// Constant time comparison without Node.js APIs: this module is also loaded
// by routes that run in the Edge runtime.
function safeEqual(a: string, b: string) {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

export function isValidPagePassword(
  _page: Pick<PageRow, "password">,
  candidate?: string | null,
) {
  if (!_page.password || !candidate) return false;
  return safeEqual(_page.password, candidate);
}

export function isAllowedEmailDomain(
  _page: Pick<PageRow, "authEmailDomains">,
  email?: string | null,
) {
  const emailDomain = email?.split("@")[1]?.toLowerCase();
  if (!emailDomain) return false;
  const allowedDomains = (_page.authEmailDomains ?? "")
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
  return allowedDomains.includes(emailDomain);
}

/**
 * Access control for a resolved page. `public` pages are open, `password`
 * pages need the protected cookie, `email-domain` pages need a viewer session
 * with an allowed email domain. Anything else is denied.
 */
export async function hasPageAccess(
  _page: PageRow,
  {
    getCookie,
    getSession,
  }: {
    getCookie: (name: string) => string | undefined;
    getSession?: () => Promise<ViewerSession>;
  },
) {
  const accessType = _page.accessType ?? "public";

  if (accessType === "public") return true;

  if (accessType === "password") {
    return isValidPagePassword(
      _page,
      getCookie(createProtectedCookieKey(_page.slug)),
    );
  }

  if (accessType === "email-domain") {
    if (!getSession) return false;
    const session = await getSession();
    return isAllowedEmailDomain(_page, session?.user?.email);
  }

  return false;
}
