"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ContentBlocks } from "@/components/content";
import { questionNumber } from "@/components/quiz";
import { Badge, Button, Divider, ScoreRing } from "@/components/ui";
import { activeTarget, aiAnalyzeSection, aiExplain, aiGradeSubjectives } from "@/lib/ai";
import { expectedDisplay, gradeObjective, heuristicGrade } from "@/lib/grading";
import { useStore } from "@/lib/state";
import { groupQuestionsByOutline, totalScore } from "@/lib/tsq";
import {
  QUESTION_TYPE_LABEL,
  answerDisplay,
  isObjective,
  type Attempt,
  type Question,
  type QuestionGrade,
} from "@/lib/types";

function statusOf(grade: QuestionGrade | undefined): { label: string; tone: "success" | "danger" | "warning" } {
  if (!grade) return { label: "未批改", tone: "warning" };
  if (grade.score >= grade.fullScore) return { label: "正确", tone: "success" };
  if (grade.score > 0) return { label: "部分正确", tone: "warning" };
  return { label: "错误", tone: "danger" };
}

export default function ResultPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { ready, papers, attempts, settings, saveAttempt, startAttempt } = useStore();

  const paperId = decodeURIComponent(params?.id ?? "");
  const paper = useMemo(() => papers.find((item) => item.meta.id === paperId) ?? null, [papers, paperId]);
  const wanted = search.get("attempt");
  const source = useMemo(() => {
    if (!paper) return null;
    const list = attempts
      .filter((item) => item.paperId === paper.meta.id)
      .sort((a, b) => b.startedAt - a.startedAt);
    if (wanted) return list.find((item) => item.id === wanted) ?? null;
    return list.find((item) => item.status === "graded") ?? list.find((item) => item.status === "submitted") ?? null;
  }, [attempts, paper, wanted]);

  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [phase, setPhase] = useState<"idle" | "grading" | "explaining" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const started = useRef(false);

  useEffect(() => {
    if (attempt || !source) return;
    setAttempt(source);
  }, [attempt, source]);

  const target = useMemo(() => activeTarget(settings), [settings]);

  const runGrading = useCallback(
    async (current: Attempt) => {
      if (!paper) return;
      const grades: Record<string, QuestionGrade> = { ...current.grades };
      for (const question of paper.questions) {
        if (grades[question.id]) continue;
        const objective = gradeObjective(question, current.answers[question.id]);
        if (objective) grades[question.id] = objective;
      }
      const subjective = paper.questions.filter(
        (question) => question.type === "short_answer" || question.type === "essay",
      );
      if (target && subjective.length > 0) {
        setPhase("grading");
        setMessage(`正在让 ${target.model} 批改 ${subjective.length} 道主观题…`);
        try {
          const aiGrades = await aiGradeSubjectives(settings, target, paper, { ...current, grades });
          for (const grade of aiGrades) grades[grade.questionId] = grade;
          for (const question of subjective) {
            if (!grades[question.id]) grades[question.id] = heuristicGrade(question, current.answers[question.id]);
          }
          const next: Attempt = { ...current, grades, status: "graded" };
          setAttempt(next);
          await saveAttempt(next);
          setPhase("done");
          setMessage("AI 批改完成");
          return;
        } catch (failure) {
          setMessage(
            `AI 批改失败：${failure instanceof Error ? failure.message : String(failure)}；已改用关键词降级判分。`,
          );
        }
      }
      for (const question of subjective) {
        if (!grades[question.id]) grades[question.id] = heuristicGrade(question, current.answers[question.id]);
      }
      const next: Attempt = { ...current, grades, status: "graded" };
      setAttempt(next);
      await saveAttempt(next);
      setPhase("done");
      if (!target) setMessage("AI 未配置：主观题按评分要点做了关键词降级判分，结果仅供参考。");
    },
    [paper, saveAttempt, settings, target],
  );

  useEffect(() => {
    if (!attempt || !paper || started.current) return;
    if (attempt.status === "graded" && Object.keys(attempt.grades).length > 0) {
      started.current = true;
      return;
    }
    started.current = true;
    void runGrading(attempt);
  }, [attempt, paper, runGrading]);

  const retryGrading = async () => {
    if (!attempt) return;
    started.current = true;
    await runGrading({ ...attempt, status: "submitted" });
  };

  const retryAttempt = async () => {
    if (!paper) return;
    const created = await startAttempt(paper.meta.id);
    router.push(`/papers/${encodeURIComponent(paper.meta.id)}/quiz?attempt=${created.id}`);
  };

  const explainWithAi = async (question: Question) => {    if (!attempt || !paper) return;
    if (!target) {
      setMessage("先在设置里配置并启用模型服务，才能让 AI 写解析。");
      return;
    }
    setPhase("explaining");
    setMessage("正在生成解析…");
    try {
      const result = await aiExplain(settings, target, [question]);
      const text = result[question.id];
      if (!text) throw new Error("模型没有返回解析");
      const grades = { ...attempt.grades };
      const grade = grades[question.id];
      if (grade) {
        grades[question.id] = { ...grade, explanation: text, explanationSource: "ai" };
      }
      const next = { ...attempt, grades };
      setAttempt(next);
      await saveAttempt(next);
      setPhase("done");
      setMessage("解析已生成");
    } catch (failure) {
      setPhase("error");
      setMessage(`生成解析失败：${failure instanceof Error ? failure.message : String(failure)}`);
    }
  };

  /* 本大题解析：这一大题的 AI 总评 + 每道题的 AI 分析 */
  const [sectionBusy, setSectionBusy] = useState("");

  const runSectionAnalyze = async (groupId: string) => {
    if (!attempt || !paper) return;
    if (!target) {
      setMessage("先在设置里配置并启用模型服务，才能做本大题解析。");
      return;
    }
    const group = groups.find((item) => item.id === groupId);
    if (!group) return;
    setSectionBusy(groupId);
    setPhase("explaining");
    setMessage("AI 正在分析本大题…");
    try {
      const questions = group.items.map((item) => item.question);
      const scores = questions.map((question) => ({
        score: attempt.grades[question.id]?.score ?? 0,
        full: question.score,
        correct: attempt.grades[question.id]?.correct ?? false,
      }));
      const { overview, notes } = await aiAnalyzeSection(
        settings,
        target,
        group.title,
        questions,
        scores,
        (progress) => setMessage(progress),
      );
      const grades = { ...attempt.grades };
      for (const [questionId, note] of Object.entries(notes)) {
        const grade = grades[questionId];
        if (grade) grades[questionId] = { ...grade, aiNote: note };
      }
      const next: Attempt = {
        ...attempt,
        grades,
        sectionOverviews: { ...(attempt.sectionOverviews ?? {}), [groupId]: overview },
      };
      setAttempt(next);
      await saveAttempt(next);
      setPhase("done");
      setMessage(`「${group.title}」分析完成：本大题总评 + ${questions.length} 道题`);
    } catch (failure) {
      setPhase("error");
      setMessage(`本大题分析失败：${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setSectionBusy("");
    }
  };

  if (!ready) return <div className="px-7 py-6 text-[calc(13px*var(--fs))] text-faint">正在读取成绩…</div>;
  if (!paper || !attempt) {
    return (
      <div className="px-7 py-6 text-[calc(13px*var(--fs))] text-faint">
        找不到这次作答记录。
        <Link href="/" className="ml-2 text-accent">
          返回题库
        </Link>
      </div>
    );
  }

  const groups = groupQuestionsByOutline(paper);
  const grades = Object.values(attempt.grades) as QuestionGrade[];
  const score = grades.reduce((sum, grade) => sum + grade.score, 0);
  const full = totalScore(paper);
  const correct = grades.filter((grade) => grade.correct).length;
  const wrong = grades.filter((grade) => !grade.correct && grade.score === 0).length;
  const partial = grades.length - correct - wrong;
  const missingExplanations = paper.questions.filter((question) => {
    if (!isObjective(question.type)) return false;
    return !(attempt.grades[question.id]?.explanation ?? "").trim();
  }).length;
  const groupIndexById = new Map<number, number>();
  groups.forEach((group, groupIdx) => {
    for (const item of group.items) groupIndexById.set(item.index, groupIdx);
  });

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-7 py-6">
      <div className="flex items-center gap-2 text-[calc(12px*var(--fs))] text-faint">
        <Link href="/" className="hover:text-body">
          题库
        </Link>
        <span>/</span>
        <Link href={`/papers/${encodeURIComponent(paper.meta.id)}`} className="hover:text-body">
          {paper.meta.title}
        </Link>
        <span>/</span>
        <span className="text-muted">成绩</span>
      </div>

      <header className="card flex flex-col gap-4 p-5 lg:flex-row lg:items-center">
        <ScoreRing score={score} total={full} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{paper.meta.subject || "试卷"}</Badge>
            <Badge>{paper.questions.length} 题</Badge>
            <Badge>客观题 {paper.questions.filter((q) => isObjective(q.type)).length}</Badge>
            <Badge>主观题 {paper.questions.filter((q) => !isObjective(q.type)).length}</Badge>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: "正确", value: correct, tone: "text-accent" },
              { label: "部分正确", value: partial, tone: "text-warning" },
              { label: "错误", value: wrong, tone: "text-danger" },
              {
                label: "正确率",
                value: `${grades.length ? Math.round((correct / grades.length) * 100) : 0}%`,
                tone: "text-body",
              },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-line bg-surface-1 px-3 py-2">
                <div className={`text-[calc(17px*var(--fs))] font-semibold ${item.tone}`}>{item.value}</div>
                <div className="mt-0.5 text-[calc(10.5px*var(--fs))] text-faint">{item.label}</div>
              </div>
            ))}
          </div>
          <div className="text-[calc(11.5px*var(--fs))] text-faint">
            {phase === "grading" || phase === "explaining" ? (
              <span className="text-warning">{message}</span>
            ) : message ? (
              <span>{message}</span>
            ) : (
              <span>
                {target
                  ? `批改来源：自动判分 + ${target.model}（AI 批改主观题）`
                  : "批改来源：自动判分 / 关键词降级（AI 未配置）"}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-2">
          <Button kind="primary" onClick={() => router.push(`/papers/${encodeURIComponent(paper.meta.id)}`)}>
            返回详情
          </Button>
          <Button onClick={() => void retryAttempt()}>再做一次</Button>
          {target ? (
            <Button
              kind="ghost"
              onClick={() => void retryGrading()}
              disabled={phase === "grading" || phase === "explaining"}
            >
              重试 AI 批改
            </Button>
          ) : null}
          <Link href="/" className="text-center text-[calc(12px*var(--fs))] text-faint hover:text-body">
            返回题库
          </Link>
        </div>
      </header>

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-[calc(14px*var(--fs))] font-medium text-body">逐题批改</h2>
        {paper.questions.map((question, index) => {
          const groupIdx = groupIndexById.get(index) ?? -1;
          const group = groupIdx >= 0 ? groups[groupIdx] : null;
          const showHeader = group ? group.items[0]?.index === index : false;
          const groupScore = group
            ? group.items.reduce((sum, item) => sum + (attempt.grades[item.question.id]?.score ?? 0), 0)
            : 0;
          const groupFull = group ? group.items.reduce((sum, item) => sum + item.question.score, 0) : 0;
          const grade = attempt.grades[question.id];
          const status = statusOf(grade);
          const expanded = open[question.id] ?? false;
          const explanation = grade?.explanation ?? "";
          return (
            <Fragment key={question.id}>
              {showHeader && group ? (
                <div className="mt-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2 px-1">
                    <span className="text-[calc(12px*var(--fs))] font-medium text-muted">{group.title}</span>
                    <span className="text-[calc(10.5px*var(--fs))] text-faint">
                      {group.items.length} 题 · {Math.round(groupScore * 10) / 10}/{groupFull} 分
                    </span>
                    <span className="h-px flex-1 bg-line" />
                    <Button
                      size="sm"
                      kind="ghost"
                      onClick={() => void runSectionAnalyze(group.id)}
                      disabled={sectionBusy !== "" || phase === "grading"}
                      title={
                        target
                          ? "让 AI 分析这一大题的得分与失分原因，并逐题写分析"
                          : "需先在设置里配置模型服务"
                      }
                    >
                      {sectionBusy === group.id
                        ? "分析中…"
                        : (attempt.sectionOverviews ?? {})[group.id]
                          ? "重新分析本大题"
                          : "本大题解析"}
                    </Button>
                  </div>
                  {(attempt.sectionOverviews ?? {})[group.id] ? (
                    <div className="rounded-lg border border-accent/20 bg-accent/6 px-3 py-2">
                      <div className="mb-1 flex items-center gap-1.5 text-[calc(10.5px*var(--fs))] text-accent">
                        本大题分析
                        <span className="text-faint">（{target?.model ?? "AI"}）</span>
                      </div>
                      <div className="whitespace-pre-wrap text-[calc(12.5px*var(--fs))] leading-relaxed text-muted">
                        {(attempt.sectionOverviews ?? {})[group.id]}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            <article className="card overflow-hidden">
              <button
                type="button"
                onClick={() => setOpen((current) => ({ ...current, [question.id]: !expanded }))}
                className="flex w-full items-center gap-2.5 px-4 py-3 text-left transition hover:bg-surface-1"
              >
                <span className="text-[calc(12px*var(--fs))] text-faint">{questionNumber(question, index)}</span>
                <Badge>{QUESTION_TYPE_LABEL[question.type]}</Badge>
                <span className="min-w-0 flex-1 truncate text-[calc(13px*var(--fs))] text-body/90">
                  {question.stem.blocks
                    .map((block) => (block.kind === "paragraph" || block.kind === "quote" ? block.text : ""))
                    .join(" ")
                    .slice(0, 80) || "（无题干）"}
                </span>
                <span className="shrink-0 text-[calc(12px*var(--fs))] text-muted">
                  {grade ? `${Math.round(grade.score * 10) / 10} / ${grade.fullScore}` : "—"}
                </span>
                <Badge tone={status.tone}>{status.label}</Badge>
                <span className={`text-faint transition ${expanded ? "rotate-90" : ""}`}>›</span>
              </button>
              {expanded ? (
                <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-line bg-surface-2 px-3 py-2">
                      <div className="text-[calc(10.5px*var(--fs))] text-faint">你的答案</div>
                      <div className="mt-1 whitespace-pre-wrap text-[calc(12.5px*var(--fs))] text-body/90">
                        {answerDisplay(attempt.answers[question.id])}
                      </div>
                    </div>
                    <div className="rounded-lg border border-line bg-surface-2 px-3 py-2">
                      <div className="text-[calc(10.5px*var(--fs))] text-faint">标准答案</div>
                      <div className="mt-1 whitespace-pre-wrap text-[calc(12.5px*var(--fs))] text-body/90">
                        {grade?.expected && !question.reference.choiceIds.length && question.type !== "fill_blank"
                          ? grade.expected
                          : expectedDisplay(question)}
                      </div>
                    </div>
                  </div>
                  {grade?.feedback ? (
                    <div className="text-[calc(12.5px*var(--fs))] leading-relaxed text-muted">
                      <span className="text-faint">反馈：</span>
                      {grade.feedback}
                    </div>
                  ) : null}
                  {explanation ? (
                    <div className="rounded-lg border border-info/20 bg-info/6 px-3 py-2">
                      <div className="mb-1 flex items-center gap-1.5 text-[calc(10.5px*var(--fs))] text-info">
                        解析
                        <span className="text-faint">
                          {grade?.explanationSource === "ai" ? "（AI 生成）" : "（试卷自带）"}
                        </span>
                      </div>
                      <div className="whitespace-pre-wrap text-[calc(12.5px*var(--fs))] leading-relaxed text-muted">
                        {explanation}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        kind="ghost"
                        onClick={() => void explainWithAi(question)}
                        disabled={phase === "explaining"}
                      >
                        让 AI 写解析
                      </Button>
                      {!target ? <span className="text-[calc(11px*var(--fs))] text-faint">（需先在设置里配置模型服务）</span> : null}
                    </div>
                  )}
                  {grade?.aiNote ? (
                    <div className="rounded-lg border border-accent/20 bg-accent/6 px-3 py-2">
                      <div className="mb-1 flex items-center gap-1.5 text-[calc(10.5px*var(--fs))] text-accent">
                        AI 分析
                        <span className="text-faint">（总解析）</span>
                      </div>
                      <div className="whitespace-pre-wrap text-[calc(12.5px*var(--fs))] leading-relaxed text-muted">
                        {grade.aiNote}
                      </div>
                    </div>
                  ) : null}
                  {Array.isArray(question.reference.rubric) && question.reference.rubric.length > 0 ? (
                    <>
                      <Divider />
                      <div>
                        <div className="mb-1 text-[calc(10.5px*var(--fs))] text-faint">评分要点</div>
                        <ul className="list-inside list-disc text-[calc(12px*var(--fs))] leading-relaxed text-muted">
                          {question.reference.rubric.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </>
                  ) : null}
                  <div>
                    <div className="mb-1 text-[calc(10.5px*var(--fs))] text-faint">题干</div>
                    <div className="rounded-lg border border-line bg-surface-2 px-3 py-2">
                      <ContentBlocks content={question.stem} />
                    </div>
                  </div>
                </div>
              ) : null}
            </article>
            </Fragment>
          );
        })}
      </section>
    </div>
  );
}
