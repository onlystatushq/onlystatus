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

const ACCESS_TOKEN_VERSION = "v1";

function getAccessTokenSecret() {
  return process.env.STATUS_PAGE_AUTH_SECRET || process.env.AUTH_SECRET || "";
}

/**
 * With a server side secret the access token cannot be derived from a guessed
 * password, so presenting a token says nothing about the password.
 */
export function hasAccessTokenSecret() {
  return getAccessTokenSecret().length > 0;
}

/**
 * The value of the cookie a visitor gets after entering the page password.
 * It is derived from the password (and the server secret, when one is set)
 * instead of being the password: reading the cookie does not reveal the
 * password, and changing the password invalidates every cookie.
 */
const warned = globalThis as unknown as {
  __onlystatusAccessSecretWarned?: boolean;
};

function warnWithoutSecret() {
  if (hasAccessTokenSecret() || warned.__onlystatusAccessSecretWarned) return;
  warned.__onlystatusAccessSecretWarned = true;
  console.warn(
    "[status-page] STATUS_PAGE_AUTH_SECRET is not set. Access cookies of password protected pages are derived from the page password only. Set the secret to make them independent of it.",
  );
}

/**
 * Whether a cookie value has the shape of a current access token. Cookies
 * from before the token (they held the password) do not.
 */
export function looksLikePageAccessToken(value?: string | null) {
  return Boolean(value?.startsWith(`${ACCESS_TOKEN_VERSION}.`));
}

export async function createPageAccessToken(
  _page: Pick<PageRow, "id" | "password">,
) {
  if (!_page.password) return null;
  warnWithoutSecret();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`${getAccessTokenSecret()}:${_page.password}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`page-access:${ACCESS_TOKEN_VERSION}:${_page.id}`),
  );
  const hex = Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${ACCESS_TOKEN_VERSION}.${hex}`;
}

export async function isValidPageAccessToken(
  _page: Pick<PageRow, "id" | "password">,
  candidate?: string | null,
) {
  if (!candidate || !looksLikePageAccessToken(candidate)) return false;
  const token = await createPageAccessToken(_page);
  if (!token) return false;
  return safeEqual(token, candidate);
}

const ACCESS_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

/**
 * `Set-Cookie` value for the access token. The cookie is not readable by
 * scripts. `secure` is only dropped for plain HTTP deployments, where a
 * `Secure` cookie would never be stored.
 */
export function serializePageAccessCookie(
  _page: Pick<PageRow, "slug">,
  token: string | null,
  { secure = true }: { secure?: boolean } = {},
) {
  const attributes = [
    `${createProtectedCookieKey(_page.slug)}=${token ?? ""}`,
    "Path=/",
    `Max-Age=${token ? ACCESS_COOKIE_MAX_AGE : 0}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

/**
 * Whether the visitor reached us over HTTPS, as far as the request tells.
 */
export function isSecureRequest(headers: Headers, fallbackProtocol?: string) {
  const forwarded = headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwarded === "https") return true;
  if (forwarded === "http") return false;
  return fallbackProtocol ? fallbackProtocol.startsWith("https") : true;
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
 * pages need the access token cookie, `email-domain` pages need a viewer session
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
    return isValidPageAccessToken(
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
