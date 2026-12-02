"use client";

import type { Block, RichText } from "@/lib/types";

function isDirections(text: string): boolean {
  const value = text.trim().toLowerCase();
  return value.startsWith("directions:") || value.startsWith("directions：");
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p className="text-[14.5px] leading-[1.85] text-body/92 whitespace-pre-wrap">{block.text}</p>
      );
    case "quote":
      return (
        <blockquote className="rounded-lg border border-line bg-white/4 px-3.5 py-2.5 text-[14px] leading-[1.8] text-muted">
          <span className="text-faint">“</span>
          {block.text}
          <span className="text-faint">”</span>
        </blockquote>
      );
    case "code":
      return (
        <div className="overflow-hidden rounded-lg border border-line bg-black/40">
          {block.language ? (
            <div className="border-b border-line px-3 py-1.5 font-mono text-[11px] text-faint">
              {block.language}
            </div>
          ) : null}
          <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[12.5px] leading-relaxed text-body/85">
            {block.code}
          </pre>
        </div>
      );
    case "image":
      return (
        <figure className="overflow-hidden rounded-lg border border-line">
          {/* 本地/远程图片直接引用，不内嵌到 .tsq 里 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={block.uri} alt={block.caption ?? "题目图片"} className="max-h-[420px] w-auto" />
          {block.caption ? (
            <figcaption className="border-t border-line px-3 py-1.5 text-[11px] text-faint">
              {block.caption}
            </figcaption>
          ) : null}
        </figure>
      );
    case "audio":
      return (
        <div className="rounded-lg border border-line bg-white/4 px-3.5 py-2.5">
          <div className="mb-2 text-[12px] text-muted">{block.caption || "听力音频"}</div>
          <audio controls src={block.uri} className="w-full" />
        </div>
      );
  }
}

/** 段落底色轮换（阅读材料用）：每段一个淡淡的颜色框，整体仍在一个大框里。 */
const PARAGRAPH_TONES = [
  "126,226,168",
  "121,169,247",
  "186,148,255",
  "240,189,106",
  "118,203,214",
];

/** 题目/材料内容：Directions 段渲染成「题目说明」卡片，与正文区分。 */
export function ContentBlocks({
  content,
  boxed = false,
}: {
  content: RichText;
  boxed?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {content.blocks.map((block, index) =>
        block.kind === "paragraph" && isDirections(block.text) ? (
          <div
            key={index}
            className="rounded-lg border border-info/20 bg-info/8 px-3.5 py-2.5"
          >
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-info">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8h.01M11 12h1v4h1" strokeLinecap="round" />
              </svg>
              题目说明 · Directions
            </div>
            <p className="text-[12.5px] leading-[1.75] text-muted">{block.text}</p>
          </div>
        ) : boxed && block.kind === "paragraph" ? (
          <p
            key={index}
            className="rounded-lg border px-3.5 py-2.5 text-[14px] leading-[1.85] whitespace-pre-wrap text-body/92"
            style={{
              borderColor: `rgba(${PARAGRAPH_TONES[index % PARAGRAPH_TONES.length]},0.22)`,
              background: `linear-gradient(180deg, rgba(${
                PARAGRAPH_TONES[index % PARAGRAPH_TONES.length]
              },0.09), rgba(${PARAGRAPH_TONES[index % PARAGRAPH_TONES.length]},0.035))`,
            }}
          >
            {block.text}
          </p>
        ) : (
          <BlockView key={index} block={block} />
        ),
      )}
    </div>
  );
}

/** 单段纯文本（列表摘要用）。 */
export function PlainText({ content, className = "" }: { content: RichText; className?: string }) {
  const text = content.blocks
    .map((block) => (block.kind === "paragraph" || block.kind === "quote" ? block.text : ""))
    .filter(Boolean)
    .join(" ");
  return <span className={className}>{text}</span>;
}
