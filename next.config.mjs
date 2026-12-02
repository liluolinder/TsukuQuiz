/**
 * GitHub Pages（Actions 部署）走纯静态导出：
 *   GITHUB_PAGES=1 NEXT_PUBLIC_STATIC=1 NEXT_PUBLIC_BASE_PATH=/TsukuQuiz pnpm build  →  out/
 * 本地开发 / `pnpm start`（Node 运行时，带 /api 代理）保持默认配置。
 */
const isPages = process.env.GITHUB_PAGES === "1";
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").trim();

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  ...(isPages
    ? {
        output: "export",
        trailingSlash: true,
        images: { unoptimized: true },
        ...(basePath ? { basePath, assetPrefix: basePath } : {}),
      }
    : {}),
};

export default nextConfig;
