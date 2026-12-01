"use client";

import { parseAsString, useQueryState } from "nuqs";
import { useEffect } from "react";

/**
 * A password in the address (`?pw=`) is handled by the middleware, which
 * answers with the access cookie and a redirect to the address without it.
 * This only clears a leftover parameter on client side navigations, so the
 * password does not linger in the address bar or in copied links.
 */
export function PasswordWrapper({ children }: { children?: React.ReactNode }) {
  const [password, setPassword] = useQueryState("pw", parseAsString);

  useEffect(() => {
    if (password) setPassword(null);
  }, [password, setPassword]);

  return children;
}
