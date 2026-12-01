/**
 * Name of the cookie that holds the password of a password protected page.
 * Shared by the browser (login form) and the server (access checks).
 */
export function createProtectedCookieKey(value: string) {
  return `secured-${value}`;
}
