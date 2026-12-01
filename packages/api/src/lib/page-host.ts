/**
 * Host based page resolution shared by the status page middleware and the
 * status page API. This file must stay free of server only imports.
 */

export type PageKey = {
  /**
   * - `hostname`: the host itself selects the page (subdomain or custom domain)
   * - `pathname`: the first path segment selects the page (path routing)
   */
  mode: "hostname" | "pathname";
  key: string;
};

const DEFAULT_STATUS_PAGE_DOMAIN = "localhost";

export function getStatusPageDomain() {
  return process.env.STATUS_PAGE_DOMAIN ?? DEFAULT_STATUS_PAGE_DOMAIN;
}

/**
 * Returns the page key encoded in the host, or `null` when the host is the
 * base domain, localhost or an IP address.
 */
export function getHostSubdomain(
  rawHost?: string | null,
  rawStatusPageDomain = getStatusPageDomain(),
) {
  const host = normalizeHost(rawHost);
  if (!host) return null;
  const statusPageDomain = rawStatusPageDomain.toLowerCase();

  // Exclude localhost and IP addresses from being treated as subdomains
  if (host.match(/^(localhost|\d+\.\d+\.\d+\.\d+|\[[0-9a-f:.]+\])(:\d+)?$/)) {
    return null;
  }

  // Handle subdomains of localhost (e.g., hello.localhost:3000)
  const localhostMatch = host.match(/^([^.]+)\.localhost(:\d+)?$/);
  if (localhostMatch) {
    return localhostMatch[1] || null;
  }

  // Strip port for domain matching
  const hostWithoutPort = host.replace(/:\d+$/, "");

  // Subdomain of the base domain (e.g., myapp.status.example.com -> myapp)
  if (hostWithoutPort.endsWith(`.${statusPageDomain}`)) {
    const sub = hostWithoutPort.slice(
      0,
      hostWithoutPort.length - statusPageDomain.length - 1,
    );
    return sub || null;
  }

  // The base domain itself carries no page key
  if (hostWithoutPort === statusPageDomain) {
    return null;
  }

  // Any other domain is treated as a custom domain
  return hostWithoutPort;
}

// A host name or a bracketed IPv6 address, with an optional port
const HOST_PATTERN = /^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(:\d{1,5})?$/;

/**
 * Normalises a host header value: lower case, no trailing dot. Anything that
 * is not a single plain host is rejected: an empty value, a comma separated
 * list, or a value with characters that mean something else in a URL (`@`,
 * `/`, `\`, `?`, `#`), because redirects are built from it.
 */
export function normalizeHost(value?: string | null) {
  const host = value?.trim().toLowerCase();
  if (!host || !HOST_PATTERN.test(host)) return null;
  return host.replace(/\.(?=(:\d+)?$)/, "");
}

/**
 * The host a visitor used. A reverse proxy in front of the status page must
 * set (or overwrite) `X-Forwarded-Host`, otherwise the value is client
 * controlled.
 */
export function getEffectiveHost(headers: Headers, fallback?: string | null) {
  return (
    normalizeHost(headers.get("x-forwarded-host")) ??
    normalizeHost(headers.get("host")) ??
    normalizeHost(fallback)
  );
}

/**
 * Maps a request (host + pathname) to the key used to look up its page.
 */
export function resolvePageKey({
  host,
  pathname,
  statusPageDomain = getStatusPageDomain(),
}: {
  host?: string | null;
  pathname?: string | null;
  statusPageDomain?: string;
}): PageKey {
  const hostnames = normalizeHost(host)?.split(/[.:]/) ?? [];
  const pathnames = pathname?.split("/") ?? [];
  const subdomain = getHostSubdomain(host, statusPageDomain);

  if (subdomain !== null) {
    return { mode: "hostname", key: subdomain.toLowerCase() };
  }

  if (hostnames.length > 2 && hostnames[0] !== "www") {
    return { mode: "hostname", key: hostnames[0].toLowerCase() };
  }

  return { mode: "pathname", key: pathnames[1]?.toLowerCase() ?? "" };
}
