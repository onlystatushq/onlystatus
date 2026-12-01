import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { createTRPCContext } from "@openstatus/api";
import { statusPageAppRouter } from "@openstatus/api/src/status-page";

export const runtime = "nodejs";

const handler = (req: NextRequest) =>
  fetchRequestHandler({
    endpoint: "/api/trpc/edge",
    // NOTE: only the status page router is mounted here, never the dashboard API
    router: statusPageAppRouter,
    req: req,
    // The viewer session is only looked up for pages restricted by email domain
    createContext: () => createTRPCContext({ req, viewerSession: auth }),
    onError: ({ error }) => {
      console.log("Error in tRPC handler (status page)");
      console.error(error);
    },
  });

export { handler as GET, handler as POST };
