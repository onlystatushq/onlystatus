import type { DefaultSession } from "next-auth";
import NextAuth, { AuthError } from "next-auth";

import { db, eq } from "@openstatus/db";
import { viewer } from "@openstatus/db/src/schema";

import { getValidCustomDomain } from "@/lib/domain";
import { getQueryClient, trpc } from "@/lib/trpc/server";
import { headers } from "next/headers";
import { adapter } from "./adapter";
import { ResendProvider } from "./providers";

export type { DefaultSession };

/**
 * The status page signs viewer sessions with its own secret and serves auth
 * on its own origin. Viewers are not dashboard users, so nothing here should
 * depend on the dashboard configuration.
 *
 * - `STATUS_PAGE_AUTH_SECRET`: secret for viewer sessions. Falls back to
 *   `AUTH_SECRET` for existing installations.
 * - `STATUS_PAGE_AUTH_URL`: optional fixed origin for auth links. When unset
 *   the origin is derived from the request host, which is what custom domains
 *   need. `AUTH_URL` / `NEXTAUTH_URL` are ignored on purpose: in a shared env
 *   file they describe the dashboard.
 */
const statusPageAuthSecret =
  process.env.STATUS_PAGE_AUTH_SECRET || process.env.AUTH_SECRET;

if (!process.env.STATUS_PAGE_AUTH_SECRET && process.env.AUTH_SECRET) {
  const state = globalThis as { __statusPageAuthSecretWarned?: boolean };
  if (!state.__statusPageAuthSecretWarned) {
    state.__statusPageAuthSecretWarned = true;
    console.warn(
      "[status-page] STATUS_PAGE_AUTH_SECRET is not set, falling back to AUTH_SECRET. Set a dedicated secret so the status page does not share one with the dashboard.",
    );
  }
}

if (process.env.STATUS_PAGE_AUTH_URL) {
  process.env.AUTH_URL = process.env.STATUS_PAGE_AUTH_URL;
} else {
  // biome-ignore lint/performance/noDelete: env vars must be removed, not set to "undefined"
  delete process.env.AUTH_URL;
}
// biome-ignore lint/performance/noDelete: env vars must be removed, not set to "undefined"
delete process.env.NEXTAUTH_URL;

export const { handlers, signIn, signOut, auth } = NextAuth({
  debug: process.env.NODE_ENV === "development",
  secret: statusPageAuthSecret,
  // The origin comes from the request host (see docs: the reverse proxy must
  // set X-Forwarded-Host) or from STATUS_PAGE_AUTH_URL
  trustHost: true,
  adapter,
  providers: [ResendProvider],
  callbacks: {
    async signIn(params) {
      const _headers = await headers();
      const host = _headers.get("host");

      if (!host) throw new AuthError("No host found");

      const protocol = _headers.get("x-forwarded-proto") || "https";
      const req = new Request(`${protocol}://${host}`, {
        headers: new Headers(_headers),
      });
      const { prefix } = getValidCustomDomain(req);

      if (!prefix || !params.user.email) return false;

      const queryClient = getQueryClient();
      // NOTE: throws an error if the email domain is not allowed
      const query = await queryClient.fetchQuery(
        trpc.statusPage.validateEmailDomain.queryOptions({
          slug: prefix,
          email: params.user.email,
        }),
      );

      if (!query) return false;

      if (params.account?.provider === "resend") {
        // if the user is new, the id is the verification_token and not the viewer id, so we cannot update the viewer
        if (Number.isNaN(Number(params.user.id))) return true;
        await db
          .update(viewer)
          .set({ updatedAt: new Date() })
          .where(eq(viewer.id, Number(params.user.id)))
          .run();

        return true;
      }

      return false;
    },
    // Only ever redirect within the origin the sign-in started on. A
    // `callbackUrl` pointing anywhere else falls back to that origin.
    redirect: async ({ url, baseUrl }) => {
      if (url.startsWith("/") && !url.startsWith("//") && !url.includes("\\")) {
        return `${baseUrl}${url}`;
      }
      try {
        if (new URL(url).origin === new URL(baseUrl).origin) return url;
      } catch {
        // not a URL
      }
      return baseUrl;
    },
    async session(params) {
      return params.session;
    },
  },
});
