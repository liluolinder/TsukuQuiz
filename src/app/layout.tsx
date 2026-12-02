import type { Metadata, Viewport } from "next";
import "./globals.css";
import { StoreProvider } from "@/lib/state";
import { AppShell } from "@/components/app-shell";

export const metadata: Metadata = {
  title: "TsukuQuiz · 刷题",
  description: "题库浏览、刷题与 AI 批改解析（.tsq 试卷）",
};

export const viewport: Viewport = {
  themeColor: "#060a09",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <StoreProvider>
          <AppShell>{children}</AppShell>
        </StoreProvider>
      </body>
    </html>
  );
}
