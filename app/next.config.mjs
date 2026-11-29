/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      { source: "/admin", destination: "/?role=buyer" },
      { source: "/buyer", destination: "/?role=buyer" },
      { source: "/bidder", destination: "/?role=seller" },
      { source: "/seller", destination: "/?role=seller" },
    ];
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        os: false,
        path: false,
        crypto: false,
      };
    }
    return config;
  },
};

export default nextConfig;
