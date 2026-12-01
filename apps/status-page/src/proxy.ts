import {
  type NextFetchEvent,
  type NextRequest,
  NextResponse,
} from "next/server";

import { auth } from "@/lib/auth";

import {
  isAllowedEmailDomain,
  isValidPagePassword,
  resolveRequestPage,
} from "@openstatus/api/src/lib/page-access";
import { getEffectiveHost } from "@openstatus/api/src/lib/page-host";
import { createProtectedCookieKey } from "./lib/protected";

/**
 * A redirect target taken from the query string is only followed when it is
 * a plain path on the same origin. Backslashes and control characters are
 * rejected: browsers normalise them into a host change.
 */
function safeRedirectPath(raw: string | null, origin: string) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const target = new URL(raw, origin);
    if (target.origin !== new URL(origin).origin) return null;
    return `${target.pathname}${target.search}`;
  } catch {
    return null;
  }
}

function notFound() {
  return new NextResponse("Not Found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export default async function proxy(req: NextRequest, event: NextFetchEvent) {
  const url = req.nextUrl.clone();
  const effectiveHost = getEffectiveHost(req.headers, url.host) ?? url.host;
  // Only ever build redirects from a known scheme, never from a raw header
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const protocol =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : url.protocol.replace(":", "");
  const origin = `${protocol}://${effectiveHost}`;

  const {
    mode: type,
    key: prefix,
    page: _page,
    denied,
  } = await resolveRequestPage({
    host: effectiveHost,
    pathname: url.pathname,
  });

  // The page is not served by this instance (allowlist, path routing off)
  if (denied) {
    return notFound();
  }

  // No page resolved (root URL, unknown slug): pass through
  if (!_page) {
    return NextResponse.next();
  }

  const isLogin = url.pathname.endsWith("/login");
  const isCustomDomain =
    Boolean(_page.customDomain) &&
    type === "hostname" &&
    effectiveHost.replace(/:\d+$/, "") === _page.customDomain.toLowerCase();

  if (_page.accessType === "password") {
    const cookieKey = createProtectedCookieKey(_page.slug);
    const cookiePassword = req.cookies.get(cookieKey)?.value;
    const queryPassword = url.searchParams.get("pw");
    const password = queryPassword || cookiePassword;
    const isValid = isValidPagePassword(_page, password);

    if (!isValid && !isLogin) {
      const { pathname } = req.nextUrl;

      // custom domain redirect
      if (isCustomDomain) {
        const redirect = pathname.replace(`/${_page.customDomain}`, "");
        return NextResponse.redirect(
          new URL(
            `https://${_page.customDomain}/login?redirect=${encodeURIComponent(
              redirect,
            )}`,
          ),
        );
      }

      return NextResponse.redirect(
        new URL(
          `${origin}${
            type === "pathname" ? `/${prefix}` : ""
          }/login?redirect=${encodeURIComponent(pathname)}`,
        ),
      );
    }

    if (isValid && isLogin) {
      const redirect = safeRedirectPath(
        url.searchParams.get("redirect"),
        origin,
      );

      // custom domain redirect
      if (isCustomDomain) {
        return NextResponse.redirect(
          new URL(`https://${_page.customDomain}${redirect ?? "/"}`),
        );
      }

      return NextResponse.redirect(
        new URL(
          `${origin}${redirect ?? (type === "pathname" ? `/${prefix}` : "/")}`,
        ),
      );
    }

    // A valid `?pw=` has no cookie yet. The API verifies the cookie, so hand
    // the password to the rest of this request as the cookie it stands for.
    if (isValid && queryPassword && queryPassword !== cookiePassword) {
      req.cookies.set(cookieKey, queryPassword);
    }
  }

  if (_page.accessType === "email-domain") {
    // NOTE: the session is only looked up for pages restricted by email
    // domain, so public and password pages never touch the auth cookies
    const handler = auth((authReq) => {
      const hasAccess = isAllowedEmailDomain(_page, authReq.auth?.user?.email);
      const base = `${origin}${type === "pathname" ? `/${prefix}` : ""}`;

      if (!isLogin && !hasAccess) {
        return NextResponse.redirect(new URL(`${base}/login`));
      }
      if (isLogin && hasAccess) {
        return NextResponse.redirect(new URL(base || origin));
      }
      return route({ req, type, slug: _page.slug });
    });

    // biome-ignore lint/suspicious/noExplicitAny: next-auth types the wrapped handler for route handlers
    return (handler as any)(req, event);
  }

  return route({ req, type, slug: _page.slug });
}

function route({
  req,
  type,
  slug,
}: {
  req: NextRequest;
  type: "hostname" | "pathname";
  slug: string;
}) {
  const url = req.nextUrl;
  const request = { headers: req.headers };

  // Hostname-based routing (subdomain or custom domain): prepend slug to path
  // Path-based routing: slug is already in the URL, no rewrite needed
  if (type === "hostname") {
    // The rewrite below is sent through this middleware a second time, and
    // on that pass Next.js reports the original `Host` header as the
    // forwarded host. If the path already starts with the slug, the rewrite
    // already happened. This is why the reverse proxy has to preserve `Host`.
    if (url.pathname === `/${slug}` || url.pathname.startsWith(`/${slug}/`)) {
      return NextResponse.next({ request });
    }
    const rewritePath = `/${slug}${url.pathname === "/" ? "" : url.pathname}`;
    const rewriteUrl = new URL(
      `${rewritePath}${url.search}`,
      `http://localhost:${process.env.PORT || 3000}`,
    );
    return NextResponse.rewrite(rewriteUrl, { request });
  }

  return NextResponse.next({ request });
}

export const config = {
  matcher: [
    "/((?!api|assets|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
