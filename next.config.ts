import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: {
    '/api/**': ['./src/lib/routing/data/**'],
  },
}

export default nextConfig
