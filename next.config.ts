import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg"],
  outputFileTracingIncludes: {
    "/api/**/*": ["./docs/company/**/*", "./docs/internal/**/*", "./docs/marketing/**/*", "./docs/operations/**/*", "./docs/policies/**/*", "./docs/pricing/**/*"],
  },
};

export default nextConfig;
