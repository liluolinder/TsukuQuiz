"use client";

import { useEffect, useState } from "react";
import { NOTICE_EVENT, type NoticeDetail, type NoticeKind } from "@/lib/notify";

type Item = NoticeDetail & { id: number };

const TONES: Record<NoticeKind, string> = {
  error: "border-danger/40 bg-panel text-danger",
  success: "border-accent/40 bg-panel text-accent",
  info: "border-info/40 bg-panel text-info",
};

const ICONS: Record<NoticeKind, string> = {
  error: "!",
  success: "✓",
  info: "i",
};

/** 顶部通知浮层：AI 报错、保存结果等都在这里显式提示。 */
export function NoticeHost() {
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    let seq = 0;
    const onNotice = (event: Event) => {
      const detail = (event as CustomEvent<NoticeDetail>).detail;
      if (!detail?.text) return;
      seq += 1;
      const item: Item = { ...detail, id: seq };
      setItems((current) => [item, ...current].slice(0, 4));
      const ttl = detail.kind === "error" ? 15000 : 4000;
      window.setTimeout(() => {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
      }, ttl);
    };
    window.addEventListener(NOTICE_EVENT, onNotice);
    return () => window.removeEventListener(NOTICE_EVENT, onNotice);
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[90] flex flex-col items-center gap-2 px-4">
      {items.map((item) => (
        <div
          key={item.id}
          className={`pointer-events-auto flex w-full max-w-3xl items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-[var(--shadow-strong)] ${TONES[item.kind]}`}
        >
          <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center rounded-full border border-current text-[calc(11px*var(--fs))]">
            {ICONS[item.kind]}
          </span>
          <div className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[calc(12.5px*var(--fs))] leading-relaxed">
            {item.text}
          </div>
          <button
            type="button"
            onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
            className="shrink-0 rounded-md px-1.5 text-[calc(13px*var(--fs))] text-faint transition hover:text-body"
            title="关闭"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
