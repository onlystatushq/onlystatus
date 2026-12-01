import type { inferRouterOutputs } from "@trpc/server";

import { statusPageRouter } from "./router/statusPage";
import { createTRPCRouter } from "./trpc";

/**
 * The only API surface of the status page app. The dashboard routers are
 * deliberately not part of it: status page visitors are not dashboard users.
 */
export const statusPageAppRouter = createTRPCRouter({
  statusPage: statusPageRouter,
});

export type StatusPageAppRouter = typeof statusPageAppRouter;

export type StatusPageRouterOutputs = inferRouterOutputs<StatusPageAppRouter>;
