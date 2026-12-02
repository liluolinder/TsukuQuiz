"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Badge, Button, EmptyState, ProgressBar } from "@/components/ui";
import { attemptSummary, downloadPaper, useStore } from "@/lib/state";
import { totalScore } from "@/lib/tsq";
import type { Paper } from "@/lib/types";

type Notice = { tone: "ok" | "error" | "warn"; message: string; warnings: string[] };

function PaperCard({ paper }: { paper: Paper }) {
  const { latestAttempt, openAttempt, deletePaper } = useStore();
  const [confirming, setConfirming] = useState(false);
  const latest = latestAttempt(paper.meta.id);
  const open = openAttempt(paper.meta.id);
  const summary = attemptSummary(latest?.status === "graded" ? latest : undefined);
  const answered = open ? Object.keys(open.answers).length : 0;
  const total = paper.questions.length;

  return (
    <article className="card group flex flex-col gap-3 p-4 transition hover:border-line-strong">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[calc(15px*var(--fs))] font-medium text-body">{paper.meta.title}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {paper.meta.subject ? <Badge tone="accent">{paper.meta.subject}</Badge> : null}
            <Badge>{total} 题</Badge>
            <Badge>{totalScore(paper)} 分</Badge>
            {paper.meta.tags.slice(0, 3).map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </div>
        </div>
        {summary ? (
          <div className="shrink-0 text-right">
            <div className="text-[calc(20px*var(--fs))] font-semibold leading-none text-accent">
              {Math.round(summary.score * 10) / 10}
            </div>
            <div className="mt-0.5 text-[calc(10px*var(--fs))] text-faint">上次得分</div>
          </div>
        ) : null}
      </div>

      {paper.meta.description ? (
        <p className="line-clamp-2 text-[calc(12.5px*var(--fs))] leading-relaxed text-faint">{paper.meta.description}</p>
      ) : null}

      {open ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[calc(11px*var(--fs))] text-faint">
            <span>继续上次 · 已答 {answered} / {total}</span>
            <span>{Math.round((answered / Math.max(1, total)) * 100)}%</span>
          </div>
          <ProgressBar value={answered / Math.max(1, total)} height={4} />
        </div>
      ) : null}

      <div className="mt-auto flex items-center gap-2 pt-1">
        <Link
          href={`/paper?id=${encodeURIComponent(paper.meta.id)}`}
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-transparent bg-accent px-3.5 py-2 text-[calc(13px*var(--fs))] font-medium text-on-accent transition hover:bg-[#93ecb9]"
        >
          {open ? "继续做题" : summary ? "再做一次" : "开始做题"}
        </Link>
        <Link
          href={`/paper?id=${encodeURIComponent(paper.meta.id)}`}
          className="rounded-[10px] border border-line px-3 py-2 text-[calc(12.5px*var(--fs))] text-muted transition hover:bg-surface-1 hover:text-body"
        >
          详情
        </Link>
        <div className="ml-auto flex items-center gap-1.5 opacity-60 transition group-hover:opacity-100">
          <Button size="sm" kind="ghost" title="导出 .tsq" onClick={() => downloadPaper(paper)}>
            导出
          </Button>
          {confirming ? (
            <>
              <Button size="sm" kind="danger" onClick={() => void deletePaper(paper.meta.id)}>
                确认删除
              </Button>
              <Button size="sm" kind="ghost" onClick={() => setConfirming(false)}>
                取消
              </Button>
            </>
          ) : (
            <Button size="sm" kind="ghost" onClick={() => setConfirming(true)}>
              删除
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

export default function LibraryPage() {
  const { papers, ready, importPaper, attempts } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dropping, setDropping] = useState(false);

  const stats = useMemo(() => {
    const graded = attempts.filter((attempt) => attempt.status === "graded");
    return { papers: papers.length, attempts: graded.length };
  }, [papers, attempts]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const results: string[] = [];
    const warnings: string[] = [];
    for (const file of Array.from(files)) {
      const text = await file.text();
      const result = await importPaper(text, file.name);
      results.push(result.message);
      warnings.push(...result.warnings);
    }
    const failed = results.filter((message) => /不是|错误|format|version/.test(message));
    setNotice({
      tone: failed.length ? "error" : "ok",
      message: results.join("；"),
      warnings: warnings.slice(0, 4),
    });
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-7 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[calc(22px*var(--fs))] font-semibold tracking-tight text-body">题库</h1>
          <p className="mt-1 text-[calc(13px*var(--fs))] text-faint">
            {ready
              ? `${stats.papers} 份试卷 · ${stats.attempts} 次批改记录 · 数据保存在本机浏览器`
              : "正在读取本地题库…"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".tsq,application/json"
            multiple
            className="hidden"
            onChange={(event) => void handleFiles(event.target.files)}
          />
          <Button kind="primary" onClick={() => fileRef.current?.click()}>
            导入 .tsq
          </Button>
        </div>
      </header>

      {notice ? (
        <div
          className={`card flex items-start gap-2 border px-3.5 py-2.5 text-[calc(12.5px*var(--fs))] ${
            notice.tone === "ok"
              ? "border-accent/25 bg-accent/8 text-accent"
              : "border-danger/25 bg-danger/8 text-danger"
          }`}
        >
          <span>{notice.message}</span>
          {notice.warnings.length > 0 ? (
            <span className="text-faint">（{notice.warnings.join("；")}）</span>
          ) : null}
          <button className="ml-auto text-faint hover:text-body" onClick={() => setNotice(null)}>
            关闭
          </button>
        </div>
      ) : null}

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDropping(false);
          void handleFiles(event.dataTransfer.files);
        }}
        className={dropping ? "rounded-2xl ring-2 ring-accent/40" : ""}
      >
        {!ready ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <div key={index} className="card h-[168px] animate-pulse opacity-40" />
            ))}
          </div>
        ) : papers.length === 0 ? (
          <EmptyState
            title="还没有试卷"
            hint="把 .tsq 试卷拖进来，或点右上角「导入 .tsq」。也可以先在设置里配置模型服务，交卷后由 AI 批改主观题。"
            action={
              <Button kind="primary" onClick={() => fileRef.current?.click()}>
                选择 .tsq 文件
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {papers.map((paper) => (
              <PaperCard key={paper.meta.id} paper={paper} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
