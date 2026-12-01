import "server-only";

import { getEffectiveHost } from "@openstatus/api/src/lib/page-host";
import type { StatusPageAppRouter } from "@openstatus/api/src/status-page";

import { HydrationBoundary } from "@tanstack/react-query";
import { dehydrate } from "@tanstack/react-query";
import { createTRPCClient, loggerLink } from "@trpc/client";
import {
  type TRPCQueryOptions,
  createTRPCOptionsProxy,
} from "@trpc/tanstack-react-query";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { makeQueryClient } from "./query-client";
import { endingLink } from "./shared";

// IMPORTANT: Create a stable getter for the query client that
//            will return the same client during the same request.
export const getQueryClient = cache(makeQueryClient);

export const trpc = createTRPCOptionsProxy<StatusPageAppRouter>({
  queryClient: getQueryClient,
  client: createTRPCClient<StatusPageAppRouter>({
    links: [
      loggerLink({
        enabled: (opts) =>
          process.env.NODE_ENV === "development" ||
          (opts.direction === "down" && opts.result instanceof Error),
      }),
      endingLink({
        headers: {
          "x-trpc-source": "server",
        },
        fetch: (async (url, options) => {
          const cookieStore = await cookies();
          const headerStore = await headers();
          // Server-side calls go to localhost and would lose the host the
          // visitor used. Forward it so the API applies the same page
          // binding and access checks as for calls made by the browser.
          const forwardedHost = getEffectiveHost(headerStore);
          // The scheme matters as well: the viewer session cookie has a
          // different name on https than on http.
          const proto = headerStore
            .get("x-forwarded-proto")
            ?.split(",")[0]
            ?.trim()
            .toLowerCase();
          const forwardedProto =
            proto === "http" || proto === "https" ? proto : null;
          return fetch(url, {
            ...options,
            credentials: "include",
            headers: {
              ...options?.headers,
              cookie: cookieStore.toString(),
              ...(forwardedHost ? { "x-forwarded-host": forwardedHost } : {}),
              ...(forwardedProto
                ? { "x-forwarded-proto": forwardedProto }
                : {}),
            },
          });
        }) as typeof fetch,
      }),
    ],
  }),
});

export function HydrateClient(props: { children: React.ReactNode }) {
  const queryClient = getQueryClient();

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      {props.children}
    </HydrationBoundary>
  );
}

// biome-ignore lint/suspicious/noExplicitAny: FIXME: remove any
export function prefetch<T extends ReturnType<TRPCQueryOptions<any>>>(
  queryOptions: T,
) {
  const queryClient = getQueryClient();

  if (queryOptions.queryKey[1]?.type === "infinite") {
    // biome-ignore lint/suspicious/noExplicitAny: FIXME: remove any
    void queryClient.prefetchInfiniteQuery(queryOptions as any);
  } else {
    void queryClient.prefetchQuery(queryOptions);
  }
}

// biome-ignore lint/suspicious/noExplicitAny: FIXME: remove any
export function batchPrefetch<T extends ReturnType<TRPCQueryOptions<any>>>(
  queryOptionsArray: T[],
) {
  const queryClient = getQueryClient();

  for (const queryOptions of queryOptionsArray) {
    if (queryOptions.queryKey[1]?.type === "infinite") {
      // biome-ignore lint/suspicious/noExplicitAny: FIXME: remove any
      void queryClient.prefetchInfiniteQuery(queryOptions as any);
    } else {
      void queryClient.prefetchQuery(queryOptions);
    }
  }
}
