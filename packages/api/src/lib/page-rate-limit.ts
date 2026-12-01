/**
 * Limits how often a client may present a wrong password for a page.
 *
 * The counter lives in memory: it is per process and resets on restart. That
 * is enough to make online guessing impractical on a single instance. Put a
 * rate limit in front of the status page as well when it is exposed to the
 * internet (see docs/DEPLOYMENT.md).
 */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 10;
// Without a reverse proxy every visitor shares one key. A higher limit keeps
// a few mistyped passwords from locking the page for everybody.
const MAX_FAILURES_SHARED = 100;
const MAX_ENTRIES = 20_000;
const SHARED_KEY = "direct";

type Entry = { count: number; resetAt: number };

const store = globalThis as unknown as {
  __onlystatusPasswordFailures?: Map<string, Entry>;
};

function entries() {
  store.__onlystatusPasswordFailures ??= new Map<string, Entry>();
  return store.__onlystatusPasswordFailures;
}

/**
 * The client an attempt is counted against: the address the reverse proxy
 * in front of the status page saw.
 *
 * That is `X-Real-IP` when the proxy sets it, otherwise the LAST entry of
 * `X-Forwarded-For`. The first entries of that header are whatever the
 * client sent, so they must never be used: a new value per request would be
 * a new key per guess. Without a proxy all visitors share one key.
 *
 * This assumes one trusted proxy. With a second hop in front of it (a CDN)
 * the key is the address of that hop, shared by its visitors.
 */
export function getClientKey(headers?: Headers | null) {
  const realIp = headers?.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = headers
    ?.get("x-forwarded-for")
    ?.split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return forwarded?.[forwarded.length - 1] || SHARED_KEY;
}

function limitOf(clientKey: string) {
  return clientKey === SHARED_KEY ? MAX_FAILURES_SHARED : MAX_FAILURES;
}

function keyOf(pageId: number, clientKey: string) {
  return `${pageId}:${clientKey}`;
}

export function isPasswordAttemptBlocked(
  pageId: number,
  clientKey: string,
  now = Date.now(),
) {
  const entry = entries().get(keyOf(pageId, clientKey));
  if (!entry) return false;
  if (entry.resetAt <= now) {
    entries().delete(keyOf(pageId, clientKey));
    return false;
  }
  return entry.count >= limitOf(clientKey);
}

export function recordPasswordFailure(
  pageId: number,
  clientKey: string,
  now = Date.now(),
) {
  const map = entries();
  const key = keyOf(pageId, clientKey);
  const entry = map.get(key);

  if (entry && entry.resetAt > now) {
    entry.count += 1;
    return;
  }

  if (map.size >= MAX_ENTRIES) {
    for (const [existingKey, existing] of map) {
      if (existing.resetAt <= now) map.delete(existingKey);
    }
    // Still full: drop the oldest entries, Map keeps insertion order
    for (const existingKey of map.keys()) {
      if (map.size < MAX_ENTRIES) break;
      map.delete(existingKey);
    }
  }

  map.set(key, { count: 1, resetAt: now + WINDOW_MS });
}

/** Only for tests. */
export function resetPasswordFailures() {
  entries().clear();
}

export const PASSWORD_ATTEMPT_LIMIT = {
  WINDOW_MS,
  MAX_FAILURES,
  MAX_FAILURES_SHARED,
};
