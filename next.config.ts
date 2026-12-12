import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dev-only "N" button covers the first item of the phone bar.
  devIndicators: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "3mb",
    },
  },
};

export default nextConfig;
