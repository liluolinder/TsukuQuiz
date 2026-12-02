"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NoticeHost } from "@/components/notice-host";
import type { ReactNode } from "react";
import { useStore } from "@/lib/state";

const NAV = [
  { href: "/", label: "题库", icon: "stack" },
  { href: "/settings", label: "设置", icon: "gear" },
] as const;

function NavIcon({ name }: { name: string }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  if (name === "gear") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="3.2" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H5.5A1.5 1.5 0 0 1 4 15.5z" />
      <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h4.5a1.5 1.5 0 0 0 1.5-1.5z" />
    </svg>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { settings, papers, ready } = useStore();

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-[74px] shrink-0 flex-col items-center gap-2 border-r border-line bg-surface-2 py-4">
        <Link
          href="/"
          className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-accent/15 text-accent ring-1 ring-accent/30"
          title="TsukuQuiz"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 4h7l3 3h6v13H4z" />
            <path d="M8 12.5l2.5 2.5L16 9.5" />
          </svg>
        </Link>
        {NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" || pathname.startsWith("/paper") || pathname.startsWith("/quiz") || pathname.startsWith("/result") : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              className={`grid h-11 w-11 place-items-center rounded-xl border transition ${
                active
                  ? "border-accent/40 bg-accent/12 text-accent"
                  : "border-transparent text-faint hover:border-line hover:bg-surface-1 hover:text-body"
              }`}
            >
              <NavIcon name={item.icon} />
            </Link>
          );
        })}
        <div className="mt-auto flex flex-col items-center gap-2 text-[calc(11px*var(--fs))] text-faint">
          <span
            className={`h-2 w-2 rounded-full ${settings.aiEnabled ? "bg-accent" : "bg-surface-2"}`}
            title={settings.aiEnabled ? "AI 已启用" : "AI 未配置"}
          />
          <span className="[writing-mode:vertical-rl] tracking-widest text-[calc(10px*var(--fs))] uppercase">
            {ready ? `${papers.length} papers` : "loading"}
          </span>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      <NoticeHost />
    </div>
  );
}
