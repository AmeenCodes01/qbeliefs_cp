/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Note: NOT static export — this is a full Next.js server
  // with API routes, server-side auth, MySQL access.
  poweredByHeader: false,
};

module.exports = nextConfig;
