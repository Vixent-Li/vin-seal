/** @type {import('next').NextConfig} */
const nextConfig = {
  // 元指令 4.3：纯静态导出，运行时不驻留 Node.js 服务（PyWebView 直接托管 out/）
  output: 'export',
  images: { unoptimized: true },
  trailingSlash: true,
  reactStrictMode: true,
}

export default nextConfig
