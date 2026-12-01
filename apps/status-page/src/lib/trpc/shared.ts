import type { HTTPBatchLinkOptions, HTTPHeaders, TRPCLink } from "@trpc/client";
import { httpBatchLink } from "@trpc/client";

import type { StatusPageAppRouter } from "@openstatus/api/src/status-page";
import superjson from "superjson";

/**
 * Largest batch the client sends and the API accepts. Keeps one HTTP request
 * from carrying an unbounded number of procedure calls.
 */
export const MAX_BATCH_ITEMS = 20;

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
      maxItems: MAX_BATCH_ITEMS,
      url: `${getBaseUrl()}/api/trpc/edge`,
    })(runtime);
  }) satisfies TRPCLink<StatusPageAppRouter>;
