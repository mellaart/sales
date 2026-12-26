import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  // Reserved token namespace. Both native and WebKit requests are handled
  // before filesystem routes, including requests to APIs added in the future.
  async rewrites() {
    const source = "/api/:path*";
    const destination = "/training-api/:path*";
    return {
      beforeFiles: [
        { source, destination, has: [{ type: "cookie", key: "st_session", value: "training[.].*" }] },
        { source, destination, has: [{ type: "header", key: "authorization", value: "Bearer training[.].*" }] },
      ],
    };
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
