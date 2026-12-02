"use client";

import type { ReactNode } from "react";
import type { AnnotationColor, Block, RichText } from "@/lib/types";

function isDirections(text: string): boolean {
  const value = text.trim().toLowerCase();
  return value.startsWith("directions:") || value.startsWith("directions：");
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p className="text-[calc(14.5px*var(--fs))] leading-[1.85] text-body/92 whitespace-pre-wrap">{block.text}</p>
      );
    case "quote":
      return (
        <blockquote className="rounded-lg border border-line bg-surface-1 px-3.5 py-2.5 text-[calc(14px*var(--fs))] leading-[1.8] text-muted">
          <span className="text-faint">“</span>
          {block.text}
          <span className="text-faint">”</span>
        </blockquote>
      );
    case "code":
      return (
        <div className="overflow-hidden rounded-lg border border-line bg-field">
          {block.language ? (
            <div className="border-b border-line px-3 py-1.5 font-mono text-[calc(11px*var(--fs))] text-faint">
              {block.language}
            </div>
          ) : null}
          <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[calc(12.5px*var(--fs))] leading-relaxed text-body/85">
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
            <figcaption className="border-t border-line px-3 py-1.5 text-[calc(11px*var(--fs))] text-faint">
              {block.caption}
            </figcaption>
          ) : null}
        </figure>
      );
    case "audio":
      return (
        <div className="rounded-lg border border-line bg-surface-1 px-3.5 py-2.5">
          <div className="mb-2 text-[calc(12px*var(--fs))] text-muted">{block.caption || "听力音频"}</div>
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

/** 段落翻译的显示状态（阅读材料用）：点一下展开译文，再点收起。 */
export type ParagraphTranslation = {
  isOpen: (blockIndex: number, text: string) => boolean;
  text: (blockIndex: number, text: string) => string | undefined;
  toggle: (blockIndex: number, text: string) => void;
};

/** 「Questions 46 to 50 are based on the following passage.」这类是说明，不是正文段落。 */
function isPassageInstruction(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  return (
    /^questions?\s+\d+/i.test(value) ||
    /^in this section\b/i.test(value) ||
    /^the following\b/i.test(value) ||
    /^read the (following|passage)/i.test(value) ||
    /^you (should|are required)/i.test(value)
  );
}

/** 「Passage One / Section C」这类是篇章标题。 */
function isPassageHeading(text: string): boolean {
  const value = text.trim();
  return /^(passage|part|section)\s+([ivx]+|[a-z]|one|two|three|four)\b/i.test(value) && value.length <= 80;
}

/** 高亮底色的四种档位。 */
const MARK_STYLES: Record<AnnotationColor, { bg: string; deco: string; dot: string }> = {
  accent: { bg: "bg-accent/30", deco: "decoration-accent/80", dot: "bg-accent" },
  warning: { bg: "bg-warning/30", deco: "decoration-warning/80", dot: "bg-warning" },
  info: { bg: "bg-info/28", deco: "decoration-info/80", dot: "bg-info" },
  danger: { bg: "bg-danger/28", deco: "decoration-danger/80", dot: "bg-danger" },
};

/** 段落里的一段高亮：按字符区间切成 mark，供答题页选中标注用。 */
export type ParagraphMark = {
  id: string;
  start: number;
  end: number;
  hasNote: boolean;
  color?: AnnotationColor;
};

function renderMarks(
  text: string,
  marks: ParagraphMark[],
  onAnnotationClick?: (id: string) => void,
): ReactNode {
  if (marks.length === 0) return text;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  const ordered = [...marks].sort((a, b) => a.start - b.start);
  for (const mark of ordered) {
    const start = Math.max(cursor, Math.min(mark.start, text.length));
    const end = Math.max(start, Math.min(mark.end, text.length));
    if (start > cursor) nodes.push(text.slice(cursor, start));
    if (end > start) {
      nodes.push(
        <mark
          key={mark.id}
          data-annotation-id={mark.id}
          title={mark.hasNote ? "点击查看批注" : "点击管理高亮"}
          onClick={(event) => {
            event.stopPropagation();
            onAnnotationClick?.(mark.id);
          }}
          className={`cursor-pointer rounded-[3px] px-[1px] text-body ${
            MARK_STYLES[mark.color ?? "accent"].bg
          } ${
            mark.hasNote
              ? `underline decoration-dashed underline-offset-[3px] ${
                  MARK_STYLES[mark.color ?? "accent"].deco
                }`
              : ""
          }`}
        >
          {text.slice(start, end)}
        </mark>,
      );
    }
    cursor = Math.max(cursor, end);
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

/** 题目/材料内容：Directions 段渲染成「题目说明」卡片，与正文区分。 */
export function ContentBlocks({
  content,
  boxed = false,
  translation,
  annotationScope,
  marks,
  onAnnotationClick,
}: {
  content: RichText;
  boxed?: boolean;
  /** 传了就给材料段落加「点开译文」能力（解析页用）。 */
  translation?: ParagraphTranslation;
  /** 内容作用域（材料 id），配合 marks 渲染高亮。 */
  annotationScope?: string;
  /** 每个段落的高亮区间：key = block index。 */
  marks?: Record<number, ParagraphMark[]>;
  onAnnotationClick?: (id: string) => void;
}) {
  // 材料正文每个段落一个淡色框 + 序号：自带 A)/B) 的用原字母，否则 1 2 3…
  let paragraphIndex = 0;
  return (
    <div className="flex flex-col gap-2">
      {content.blocks.map((block, index) => {
        if (block.kind === "paragraph" && isDirections(block.text)) {
          return (
            <div key={index} className="rounded-lg border border-info/20 bg-info/8 px-3.5 py-2.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[calc(11px*var(--fs))] font-medium tracking-wide text-info">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8h.01M11 12h1v4h1" strokeLinecap="round" />
                </svg>
                题目说明 · Directions
              </div>
              <p className="text-[calc(12.5px*var(--fs))] leading-[1.75] text-muted">{block.text}</p>
            </div>
          );
        }
        if (boxed && block.kind === "paragraph" && isPassageHeading(block.text)) {
          return (
            <div
              key={index}
              className="px-1 pt-1 text-[calc(13px*var(--fs))] font-medium tracking-wide text-body/80"
            >
              {block.text.trim()}
            </div>
          );
        }
        if (boxed && block.kind === "paragraph" && isPassageInstruction(block.text)) {
          return (
            <div
              key={index}
              className="rounded-lg border border-dashed border-line px-3 py-2 text-[calc(12px*var(--fs))] leading-relaxed text-faint"
            >
              {block.text.trim()}
            </div>
          );
        }
        if (boxed && block.kind === "paragraph") {
          paragraphIndex += 1;
          const matched = block.text.match(/^\(?([A-Za-z])\)[\s.、:：]+/);
          const label = matched ? matched[1].toUpperCase() : String(paragraphIndex);
          const body = matched ? block.text.slice(matched[0].length) : block.text;
          const tone = PARAGRAPH_TONES[paragraphIndex % PARAGRAPH_TONES.length];
          const canTranslate = Boolean(translation);
          const open = canTranslate ? translation!.isOpen(index, body) : false;
          const translated = canTranslate ? translation!.text(index, body) : undefined;
          return (
            <div
              key={index}
              data-paragraph={index}
              onClick={canTranslate ? () => translation!.toggle(index, body) : undefined}
              className={`flex flex-col gap-1.5 rounded-lg border px-3 py-2.5 ${
                canTranslate ? "cursor-pointer transition hover:brightness-110" : ""
              }`}
              style={{
                borderColor: `rgba(${tone},0.22)`,
                background: `linear-gradient(180deg, rgba(${tone},0.09), rgba(${tone},0.035))`,
              }}
              title={canTranslate ? (open ? "点击收起译文" : "点击查看本段译文") : undefined}
            >
              <div className="flex gap-2.5">
                <span
                  className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center rounded-md border text-[calc(10.5px*var(--fs))] font-medium"
                  style={{ borderColor: `rgba(${tone},0.45)`, color: `rgb(${tone})` }}
                  title={matched ? `段落 ${label}` : `第 ${label} 段`}
                >
                  {label}
                </span>
                <p
                  data-block={index}
                  data-scope={annotationScope ?? ""}
                  className="flex-1 whitespace-pre-wrap text-[calc(14px*var(--fs))] leading-[1.85] text-body/92"
                >
                  {renderMarks(body, marks?.[index] ?? [], onAnnotationClick)}
                </p>
                {canTranslate ? (
                  <span
                    className="mt-[1px] shrink-0 self-start rounded-md border px-1.5 py-0.5 text-[calc(10px*var(--fs))]"
                    style={{ borderColor: `rgba(${tone},0.4)`, color: `rgb(${tone})` }}
                  >
                    {open ? "收起" : "译"}
                  </span>
                ) : null}
              </div>
              {open ? (
                <div className="rounded-md border border-dashed border-line-strong bg-field/60 px-2.5 py-1.5">
                  <span className="text-[calc(10px*var(--fs))] text-faint">译文</span>
                  <p className="mt-0.5 whitespace-pre-wrap text-[calc(13px*var(--fs))] leading-[1.8] text-muted">
                    {translated ?? "翻译中…"}
                  </p>
                </div>
              ) : null}
            </div>
          );
        }
        return <BlockView key={index} block={block} />;
      })}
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
