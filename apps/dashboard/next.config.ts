import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: process.env.SELF_HOST === "true" ? "standalone" : undefined,
  serverExternalPackages: ["argon2", "nodemailer", "drizzle-orm"],
  turbopack: {
    root: process.env.TURBOPACK_ROOT,
  },
  poweredByHeader: false,
  // The image optimizer is not used by this app. Keeping it disabled means
  // the server never fetches or decodes remote images on behalf of a visitor.
  images: {
    unoptimized: true,
  },
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
};

export default nextConfig;
