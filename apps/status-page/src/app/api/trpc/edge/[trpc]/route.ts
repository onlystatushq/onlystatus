import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { NextRequest } from "next/server";

import { createTRPCContext } from "@openstatus/api";
import { statusPageAppRouter } from "@openstatus/api/src/status-page";

export const runtime = "nodejs";

const handler = (req: NextRequest) =>
  fetchRequestHandler({
    endpoint: "/api/trpc/edge",
    // NOTE: only the status page router is mounted here, never the dashboard API
    router: statusPageAppRouter,
    req: req,
    createContext: () => createTRPCContext({ req }),
    onError: ({ error }) => {
      console.log("Error in tRPC handler (status page)");
      console.error(error);
    },
  });

export { handler as GET, handler as POST };
