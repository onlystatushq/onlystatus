import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { MAX_BATCH_ITEMS } from "@/lib/trpc/shared";
import { createTRPCContext } from "@openstatus/api";
import { statusPageAppRouter } from "@openstatus/api/src/status-page";

export const runtime = "nodejs";

const ENDPOINT = "/api/trpc/edge";

/**
 * A batched request carries several procedure calls. Cap the batch and never
 * accept more than one password check per request: otherwise one request is
 * as many guesses as it has entries.
 */
function isAcceptableBatch(req: NextRequest) {
  const path = req.nextUrl.pathname.slice(ENDPOINT.length + 1);
  let calls: string[];
  try {
    calls = decodeURIComponent(path).split(",");
  } catch {
    return false;
  }
  if (calls.length > MAX_BATCH_ITEMS) return false;
  return (
    calls.filter((call) => call === "statusPage.verifyPassword").length <= 1
  );
}

const handler = (req: NextRequest) => {
  if (!isAcceptableBatch(req)) {
    return new Response("Bad Request", {
      status: 400,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  return fetchRequestHandler({
    endpoint: ENDPOINT,
    // NOTE: only the status page router is mounted here, never the dashboard API
    router: statusPageAppRouter,
    req: req,
    // The viewer session is only looked up for pages restricted by email domain
    createContext: ({ resHeaders }) =>
      createTRPCContext({ req, viewerSession: auth, resHeaders }),
    onError: ({ error }) => {
      console.log("Error in tRPC handler (status page)");
      console.error(error);
    },
  });
};

export { handler as GET, handler as POST };
