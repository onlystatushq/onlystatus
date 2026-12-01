import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: process.env.SELF_HOST === "true" ? "standalone" : undefined,
  serverExternalPackages: ["argon2", "nodemailer", "drizzle-orm"],
  turbopack: {
    root: process.env.TURBOPACK_ROOT,
  },
  experimental: {
    authInterrupts: true,
  },
  poweredByHeader: false,
  // The image optimizer is not used by this app. Keeping it disabled means
  // the server never fetches or decodes remote images on behalf of a visitor.
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // NOTE: no `includeSubDomains` and no `preload`. Status pages are
          // served on custom domains we do not own: those flags would force
          // HTTPS on every other subdomain of a customer's domain.
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000",
          },
          // Directives that do not depend on how scripts and styles are
          // loaded: no plugins, no <base> rewriting, forms only post back to
          // the page, no framing by other sites.
          {
            key: "Content-Security-Policy",
            value:
              "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
          },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
