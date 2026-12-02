"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Badge, Button, EmptyState, Divider, ProgressBar } from "@/components/ui";
import { attemptSummary, downloadPaper, useStore } from "@/lib/state";
import { outlinePaths, totalScore } from "@/lib/tsq";
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, type QuestionType } from "@/lib/types";

function formatTime(ms: number): string {
  if (!ms) return "—";
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function PaperDetailPage() {
  const search = useSearchParams();
  const router = useRouter();
  const { papers, ready, attemptsOf, openAttempt, latestGraded, startAttempt } = useStore();
  const paperId = search.get("id") ?? "";
  const paper = papers.find((item) => item.meta.id === paperId);
  const attempts = paper ? attemptsOf(paper.meta.id) : [];
  const open = paper ? openAttempt(paper.meta.id) : undefined;
  const graded = paper ? latestGraded(paper.meta.id) : undefined;
  const summary = attemptSummary(graded);

  if (!ready) {
    return <div className="px-7 py-6 text-[calc(13px*var(--fs))] text-faint">正在读取试卷…</div>;
  }
  if (!paper) {
    return (
      <div className="px-7 py-6">
        <EmptyState
          title="找不到这份试卷"
          hint="它可能已经被删除。回到题库看看其它试卷。"
          action={
            <Link href="/" className="text-[calc(13px*var(--fs))] text-accent hover:underline">
              返回题库
            </Link>
          }
        />
      </div>
    );
  }

  const typeCounts = new Map<QuestionType, number>();
  const difficultyCounts = new Map<string, number>();
  for (const question of paper.questions) {
    typeCounts.set(question.type, (typeCounts.get(question.type) ?? 0) + 1);
    difficultyCounts.set(question.difficulty, (difficultyCounts.get(question.difficulty) ?? 0) + 1);
  }
  const rows = outlinePaths(paper).filter((row) => row.depth > 0 || row.count > 0);
  const answered = open ? Object.keys(open.answers).length : 0;

  const begin = async (fresh: boolean) => {
    if (fresh || !open) {
      const attempt = await startAttempt(paper.meta.id);
      router.push(`/quiz?id=${encodeURIComponent(paper.meta.id)}&attempt=${attempt.id}`);
      return;
    }
    router.push(`/quiz?id=${encodeURIComponent(paper.meta.id)}&attempt=${open.id}`);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-7 py-6">
      <div className="flex items-center gap-2 text-[calc(12px*var(--fs))] text-faint">
        <Link href="/" className="hover:text-body">
          题库
        </Link>
        <span>/</span>
        <span className="truncate text-muted">{paper.meta.title}</span>
      </div>

      <header className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[calc(21px*var(--fs))] font-semibold tracking-tight text-body">{paper.meta.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {paper.meta.subject ? <Badge tone="accent">{paper.meta.subject}</Badge> : null}
              <Badge>{paper.questions.length} 题</Badge>
              <Badge>{totalScore(paper)} 分</Badge>
              {paper.meta.tags.map((tag) => (
                <Badge key={tag}>{tag}</Badge>
              ))}
            </div>
            {paper.meta.description ? (
              <p className="mt-2.5 max-w-3xl text-[calc(13px*var(--fs))] leading-relaxed text-muted">{paper.meta.description}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button kind="primary" onClick={() => void begin(false)}>
              {open ? "继续上次作答" : "开始做题"}
            </Button>
            {open ? (
              <Button onClick={() => void begin(true)}>重新开始</Button>
            ) : null}
            {graded ? (
              <Button onClick={() => router.push(`/result?id=${encodeURIComponent(paper.meta.id)}&attempt=${graded.id}`)}>
                查看上次成绩
              </Button>
            ) : null}
            <Button kind="ghost" onClick={() => downloadPaper(paper)}>
              导出
            </Button>
          </div>
        </div>

        {open ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[calc(11px*var(--fs))] text-faint">
              <span>进行中的作答 · 已答 {answered} / {paper.questions.length}</span>
              <span>第 {open.currentIndex + 1} 题</span>
            </div>
            <ProgressBar value={answered / Math.max(1, paper.questions.length)} height={5} />
          </div>
        ) : null}

        <Divider />

        <div className="grid gap-4 text-[calc(12.5px*var(--fs))] text-muted sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="text-[calc(11px*var(--fs))] text-faint">来源</div>
            <div className="mt-1 truncate">{paper.meta.author || "未填写"}</div>
          </div>
          <div>
            <div className="text-[calc(11px*var(--fs))] text-faint">创建时间</div>
            <div className="mt-1">{formatTime(paper.meta.createdAt)}</div>
          </div>
          <div>
            <div className="text-[calc(11px*var(--fs))] text-faint">题型</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {Array.from(typeCounts.entries()).map(([type, count]) => (
                <span key={type}>
                  {QUESTION_TYPE_LABEL[type]} ×{count}
                </span>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[calc(11px*var(--fs))] text-faint">难度</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {Array.from(difficultyCounts.entries()).map(([difficulty, count]) => (
                <span key={difficulty}>
                  {DIFFICULTY_LABEL[difficulty as "easy" | "medium" | "hard"] ?? difficulty} ×{count}
                </span>
              ))}
            </div>
          </div>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[calc(14px*var(--fs))] font-medium text-body">试卷大纲</h2>
          <div className="mt-3 flex flex-col gap-1">
            {rows.map((row) => (
              <div
                key={`${row.node.id}-${row.depth}`}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-1"
                style={{ paddingLeft: 8 + row.depth * 16 }}
              >
                <span className={row.depth === 0 ? "text-[calc(13px*var(--fs))] text-body" : "text-[calc(12.5px*var(--fs))] text-muted"}>
                  {row.node.title}
                </span>
                {row.count > 0 ? (
                  <span className="ml-auto text-[calc(11px*var(--fs))] text-faint">{row.count} 题</span>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[calc(14px*var(--fs))] font-medium text-body">作答记录</h2>
            {summary ? (
              <span className="text-[calc(11px*var(--fs))] text-faint">
                最近 {Math.round(summary.score * 10) / 10} / {summary.fullScore} 分
              </span>
            ) : null}
          </div>
          {attempts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-[calc(12.5px*var(--fs))] text-faint">
              还没有作答记录
            </div>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {attempts.slice(0, 8).map((attempt) => {
                const stat = attemptSummary(attempt);
                const isGraded = attempt.status === "graded";
                return (
                  <li key={attempt.id}>
                    <Link
                      href={
                        isGraded
                          ? `/result?id=${encodeURIComponent(paper.meta.id)}&attempt=${attempt.id}`
                          : `/quiz?id=${encodeURIComponent(paper.meta.id)}&attempt=${attempt.id}`
                      }
                      className="flex items-center gap-2 rounded-lg border border-line bg-surface-1 px-3 py-2 text-[calc(12.5px*var(--fs))] transition hover:border-line-strong hover:bg-surface-2"
                    >
                      <span className="text-faint">{formatTime(attempt.startedAt)}</span>
                      <Badge tone={isGraded ? "success" : "warning"}>
                        {isGraded ? "已批改" : "进行中"}
                      </Badge>
                      <span className="ml-auto text-body">
                        {stat && isGraded
                          ? `${Math.round(stat.score * 10) / 10} / ${stat.fullScore}`
                          : `${Object.keys(attempt.answers).length} 题已答`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="px-7 py-6 text-[calc(13px*var(--fs))] text-faint">正在读取试卷…</div>}>
      <PaperDetailPage />
    </Suspense>
  );
}
