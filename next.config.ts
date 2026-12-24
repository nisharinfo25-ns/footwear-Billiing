import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "qrcode", "xlsx"],
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
  poweredByHeader: false,
  experimental: {
    serverActions: { bodySizeLimit: "6mb" },
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
