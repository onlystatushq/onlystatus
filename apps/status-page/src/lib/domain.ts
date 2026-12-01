import {
  getHostSubdomain,
  resolvePageKey,
} from "@openstatus/api/src/lib/page-host";
import type { NextRequest } from "next/server";

export const getValidSubdomain = (host?: string | null) => {
  if (!host && typeof window !== "undefined") {
    // On client side, get the host from window
    // biome-ignore lint: to fix later
    host = window.location.host;
  }

  return getHostSubdomain(host);
};

export const getValidCustomDomain = (req: NextRequest | Request) => {
  const url = "nextUrl" in req ? req.nextUrl.clone() : new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? url.host;

  const { mode, key } = resolvePageKey({ host, pathname: url.pathname });

  return { type: mode, prefix: key };
};
