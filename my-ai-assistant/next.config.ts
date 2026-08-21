import type { NextConfig } from "next";

// The mobile (Capacitor) bundle is a static export, which cannot contain route
// handlers. The web deployment therefore builds in server mode so `/api/*`
// exists, and `npm run build:mobile` opts into the static export. Native builds
// reach the API through NEXT_PUBLIC_API_BASE_URL.
const isStaticExport = process.env.NEXT_OUTPUT === "export";

const nextConfig: NextConfig = {
  ...(isStaticExport ? { output: "export" as const } : {}),
  images: {
    unoptimized: true, // Crucial for static mobile bundles
  },
};

export default nextConfig;
