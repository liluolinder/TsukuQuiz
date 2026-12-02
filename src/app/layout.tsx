import type { Metadata, Viewport } from "next";
import "./globals.css";
import { StoreProvider } from "@/lib/state";
import { AppShell } from "@/components/app-shell";
import { PREFS_BOOT_SCRIPT } from "@/lib/ui-prefs";
import { harmony, jetbrains } from "./fonts";

export const metadata: Metadata = {
  title: "TsukuQuiz · 刷题",
  description: "题库浏览、刷题与 AI 批改解析（.tsq 试卷）",
};

export const viewport: Viewport = {
  themeColor: "#060a09",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="zh-CN"
      data-theme="dark"
      data-fs="md"
      className={`${harmony.variable} ${jetbrains.variable}`}
    >
      <head>
        {/* 首屏防闪：按本地偏好先套主题与字号 */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT_SCRIPT }} />
      </head>
      <body>
        <StoreProvider>
          <AppShell>{children}</AppShell>
        </StoreProvider>
      </body>
    </html>
  );
}
