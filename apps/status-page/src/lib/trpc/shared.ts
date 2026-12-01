import type { HTTPBatchLinkOptions, HTTPHeaders, TRPCLink } from "@trpc/client";
import { httpBatchLink } from "@trpc/client";

import type { StatusPageAppRouter } from "@openstatus/api/src/status-page";
import superjson from "superjson";

const getBaseUrl = () => {
  if (typeof window !== "undefined") return "";
  // Note: status-page has its own tRPC API routes
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`; // Vercel
  return `http://localhost:${process.env.PORT || 3000}`; // Local dev and Docker (internal calls)
};

export const endingLink = (opts?: {
  fetch?: typeof fetch;
  headers?: HTTPHeaders | (() => HTTPHeaders | Promise<HTTPHeaders>);
}) =>
  ((runtime) => {
    const sharedOpts = {
      headers: opts?.headers,
      fetch: opts?.fetch,
      transformer: superjson,
      // biome-ignore lint/suspicious/noExplicitAny: FIXME: remove any
    } satisfies Partial<HTTPBatchLinkOptions<any>>;

    return httpBatchLink({
      ...sharedOpts,
      url: `${getBaseUrl()}/api/trpc/edge`,
    })(runtime);
  }) satisfies TRPCLink<StatusPageAppRouter>;
