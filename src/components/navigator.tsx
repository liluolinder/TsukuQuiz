"use client";

import { useEffect, useMemo } from "react";
import { questionNumber } from "@/components/quiz";
import { Badge } from "@/components/ui";
import {
  QUESTION_TYPE_LABEL,
  answerIsEmpty,
  type Attempt,
  type OutlineNode,
  type Paper,
} from "@/lib/types";

/** 总题目导航：悬浮窗，按大纲分类列出全部题目，点哪题跳哪题。 */
export function QuestionNavigator({
  paper,
  attempt,
  current,
  onSelect,
  onClose,
}: {
  paper: Paper;
  attempt: Attempt;
  current: number;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const { groups, total, answered } = useMemo(() => {
    const titles = new Map<string, string>();
    const order: string[] = [];
    const walk = (node: OutlineNode) => {
      titles.set(node.id, node.title);
      order.push(node.id);
      node.children.forEach(walk);
    };
    walk(paper.outline);

    const buckets = new Map<string, number[]>();
    paper.questions.forEach((question, index) => {
      const key = titles.has(question.outlineId) ? question.outlineId : "root";
      const list = buckets.get(key) ?? [];
      list.push(index);
      buckets.set(key, list);
    });
    const groupIds = Array.from(new Set([...order, ...buckets.keys()]));
    const groups = groupIds
      .filter((id) => (buckets.get(id)?.length ?? 0) > 0)
      .map((id) => ({ id, title: titles.get(id) ?? "未分类", indices: buckets.get(id) ?? [] }));
    const answered = paper.questions.filter((question) => !answerIsEmpty(attempt.answers[question.id])).length;
    return { groups, total: paper.questions.length, answered };
  }, [paper, attempt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const flagged = new Set(attempt.flagged);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="关闭题目导航"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-scrim backdrop-blur-[2px]"
      />
      <aside className="relative flex h-full w-full max-w-[430px] flex-col border-l border-line bg-panel shadow-[var(--shadow-strong)]">
        <header className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="text-[calc(14px*var(--fs))] font-medium text-body">题目导航</span>
          <Badge tone="accent">已答 {answered} / {total}</Badge>
          <span className="ml-auto text-[calc(11px*var(--fs))] text-faint">Esc 关闭</span>
          <button
            type="button"
            onClick={onClose}
            className="ml-2 grid h-7 w-7 place-items-center rounded-lg border border-line text-faint transition hover:bg-surface-1 hover:text-body"
            title="关闭"
          >
            ✕
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {groups.map((group) => (
            <section key={group.id} className="mb-4">
              <div className="mb-2 flex items-center gap-2 px-1">
                <span className="truncate text-[calc(11.5px*var(--fs))] font-medium text-muted">{group.title}</span>
                <span className="text-[calc(10.5px*var(--fs))] text-faint">{group.indices.length} 题</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
                {group.indices.map((index) => {
                  const question = paper.questions[index];
                  const done = !answerIsEmpty(attempt.answers[question.id]);
                  const active = index === current;
                  return (
                    <button
                      key={question.id}
                      type="button"
                      onClick={() => {
                        onSelect(index);
                        onClose();
                      }}
                      title={`${QUESTION_TYPE_LABEL[question.type]} · ${question.score} 分${done ? " · 已答" : ""}`}
                      className={`relative flex flex-col items-start gap-0.5 rounded-lg border px-2 py-1.5 text-left transition ${
                        active
                          ? "border-accent/50 bg-accent/15"
                          : done
                            ? "border-accent/25 bg-accent/6 hover:border-accent/40 hover:bg-accent/10"
                            : "border-line bg-surface-1 hover:border-line-strong hover:bg-surface-2"
                      }`}
                    >
                      <span className={`text-[calc(12.5px*var(--fs))] ${active ? "text-accent" : "text-body/90"}`}>
                        {questionNumber(question, index)}
                      </span>
                      <span className="text-[calc(9.5px*var(--fs))] text-faint">{QUESTION_TYPE_LABEL[question.type]}</span>
                      {flagged.has(question.id) ? (
                        <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-warning" />
                      ) : null}
                      {done ? (
                        <span className="absolute bottom-1.5 right-1.5 h-1 w-1 rounded-full bg-accent/80" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        <footer className="flex items-center gap-3 border-t border-line px-4 py-2 text-[calc(10.5px*var(--fs))] text-faint">
          <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-accent" /> 已答</span>
          <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-warning" /> 已标记</span>
          <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-surface-2" /> 未答</span>
        </footer>
      </aside>
    </div>
  );
}
