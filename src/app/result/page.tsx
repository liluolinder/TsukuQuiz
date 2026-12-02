"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ContentBlocks,
  type ParagraphMark,
  type ParagraphTranslation,
} from "@/components/content";
import { QuestionNavigator } from "@/components/navigator";
import { QuestionChips, isNumericLabel, questionNumber } from "@/components/quiz";
import { Badge, Button, ScoreRing } from "@/components/ui";
import {
  activeTarget,
  aiAnalyzeSection,
  aiExplainQuestion,
  aiGradeSubjectives,
  translateParagraph,
  type ParagraphBlank,
} from "@/lib/ai";
import { expectedBlankAnswer, expectedDisplay, gradeObjective, heuristicGrade } from "@/lib/grading";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useStore } from "@/lib/state";
import { groupQuestionsByOutline, totalScore } from "@/lib/tsq";
import {
  QUESTION_TYPE_LABEL,
  answerDisplay,
  isObjective,
  richTextText,
  type Attempt,
  type Question,
  type QuestionGrade,
} from "@/lib/types";

function statusOf(grade: QuestionGrade | undefined): {
  label: string;
  tone: "success" | "danger" | "warning";
} {
  if (!grade) return { label: "未批改", tone: "warning" };
  if (grade.score >= grade.fullScore) return { label: "正确", tone: "success" };
  if (grade.score > 0) return { label: "部分正确", tone: "warning" };
  return { label: "错误", tone: "danger" };
}

function ResultPage() {
  const search = useSearchParams();
  const router = useRouter();
  const { ready, papers, attempts, settings, saveAttempt, startAttempt } = useStore();

  const paperId = search.get("id") ?? "";
  const paper = useMemo(() => papers.find((item) => item.meta.id === paperId) ?? null, [papers, paperId]);
  const wanted = search.get("attempt");
  const source = useMemo(() => {
    if (!paper) return null;
    const list = attempts
      .filter((item) => item.paperId === paper.meta.id)
      .sort((a, b) => b.startedAt - a.startedAt);
    if (wanted) return list.find((item) => item.id === wanted) ?? null;
    return (
      list.find((item) => item.status === "graded") ??
      list.find((item) => item.status === "submitted") ??
      null
    );
  }, [attempts, paper, wanted]);

  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [phase, setPhase] = useState<"idle" | "grading" | "explaining" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [index, setIndex] = useState(0);
  const [navOpen, setNavOpen] = useState(false);
  const started = useRef(false);

  /* 左右分栏（与答题页共用同一个比例偏好） */
  const splitRef = useRef<HTMLDivElement | null>(null);
  const [split, setSplit] = useState(0.5);
  useEffect(() => {
    const saved = window.localStorage.getItem("tsukuquiz.review-split");
    const value = saved ? Number.parseFloat(saved) : Number.NaN;
    if (Number.isFinite(value)) setSplit(Math.min(0.82, Math.max(0.25, value)));
  }, []);
  useEffect(() => {
    window.localStorage.setItem("tsukuquiz.review-split", String(split));
  }, [split]);
  const beginSplitDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const container = splitRef.current;
    if (!container) return;
    event.preventDefault();
    const rect = container.getBoundingClientRect();
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const onMove = (moveEvent: PointerEvent) => {
      const ratio = (moveEvent.clientX - rect.left) / Math.max(1, rect.width);
      setSplit(Math.min(0.82, Math.max(0.25, ratio)));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 空号（第 26 空）→ 答案词与选项字母：段落翻译时把答案填进译文
  const blankAnswers = useMemo(() => {
    const map = new Map<string, { word: string; letter: string }>();
    if (!paper) return map;
    for (const question of paper.questions) {
      const stem = richTextText(question.stem);
      const matched = stem.match(/第\s*(\d{1,3})\s*[空题]/);
      if (!matched) continue;
      const answer = expectedBlankAnswer(question);
      if (answer.word) map.set(matched[1], answer);
    }
    return map;
  }, [paper]);

  const groups = useMemo(() => (paper ? groupQuestionsByOutline(paper) : []), [paper]);
  const groupIndexById = useMemo(() => {
    const map = new Map<number, number>();
    groups.forEach((group, groupIdx) => {
      for (const item of group.items) map.set(item.index, groupIdx);
    });
    return map;
  }, [groups]);

  useEffect(() => {
    if (attempt || !source) return;
    setAttempt(source);
    setIndex(Math.max(0, Math.min(source.currentIndex, (paper?.questions.length ?? 1) - 1)));
  }, [attempt, source, paper]);

  const target = useMemo(() => activeTarget(settings), [settings]);

  /* ------------------------------------------------------------ 批改 */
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
          const detail = failure instanceof Error ? failure.message : String(failure);
          setMessage(`AI 批改失败：${detail}；已改用关键词降级判分。`);
          notifyError(`AI 批改失败\n${detail}`);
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

  /* ------------------------------------------------------------ 本大题讲解（流式） */
  const [sectionBusy, setSectionBusy] = useState("");
  const [sectionLive, setSectionLive] = useState<Record<string, string>>({});
  const [sectionStatus, setSectionStatus] = useState<Record<string, string>>({});
  const [noteLive, setNoteLive] = useState<Record<string, string>>({});

  const runSectionAnalyze = async (groupId: string) => {
    if (!attempt || !paper) return;
    if (!target) {
      setMessage("先在设置里配置并启用模型服务，才能做本大题解析。");
      return;
    }
    const group = groups.find((item) => item.id === groupId);
    if (!group) return;
    const questions = group.items.map((item) => item.question);
    const scores = questions.map((question) => ({
      score: attempt.grades[question.id]?.score ?? 0,
      full: question.score,
      correct: attempt.grades[question.id]?.correct ?? false,
    }));
    setSectionBusy(groupId);
    setMessage("");
    setSectionLive((current) => ({ ...current, [groupId]: "" }));
    setSectionStatus((current) => ({ ...current, [groupId]: "AI 正在写本大题解题总纲…" }));
    try {
      const { overview, notes } = await aiAnalyzeSection(
        settings,
        target,
        group.title,
        questions,
        scores,
        {
          onProgress: (progress) =>
            setSectionStatus((current) => ({ ...current, [groupId]: progress })),
          onOverviewDelta: (_delta, full) =>
            setSectionLive((current) => ({ ...current, [groupId]: full })),
          onQuestionDelta: (questionId, _delta, full) =>
            setNoteLive((current) => ({ ...current, [questionId]: full })),
        },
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
      setMessage(`「${group.title}」讲解完成：解题总纲 + ${questions.length} 道题的详细解析`);
      notifySuccess(`「${group.title}」讲解完成`);
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : String(failure);
      setMessage(`本大题解析失败：${detail}`);
      notifyError(`本大题解析失败\n${detail}`);
    } finally {
      setSectionBusy("");
      setSectionStatus((current) => {
        const copy = { ...current };
        delete copy[groupId];
        return copy;
      });
      setSectionLive((current) => {
        const copy = { ...current };
        delete copy[groupId];
        return copy;
      });
      setNoteLive((current) => {
        const copy = { ...current };
        for (const question of questions) delete copy[question.id];
        return copy;
      });
    }
  };

  const explainWithAi = async (question: Question) => {
    if (!attempt || !paper) return;
    if (!target) {
      setMessage("先在设置里配置并启用模型服务，才能让 AI 写解析。");
      return;
    }
    setPhase("explaining");
    setMessage(`正在生成第 ${questionNumber(question, index)} 题的讲解…`);
    try {
      const text = await aiExplainQuestion(settings, target, question);
      const grades = { ...attempt.grades };
      const grade = grades[question.id];
      if (grade) grades[question.id] = { ...grade, explanation: text, explanationSource: "ai" };
      const next = { ...attempt, grades };
      setAttempt(next);
      await saveAttempt(next);
      setPhase("done");
      setMessage("讲解已生成");
    } catch (failure) {
      setPhase("error");
      const detail = failure instanceof Error ? failure.message : String(failure);
      setMessage(`生成讲解失败：${detail}`);
      notifyError(`生成讲解失败\n${detail}`);
    }
  };

  /* 段落翻译：点一下展开（首次触发 AI 翻译），再点收起 */
  const [translationOpen, setTranslationOpen] = useState<Record<string, boolean>>({});
  const [translationLive, setTranslationLive] = useState<Record<string, string>>({});
  const [translationBusy, setTranslationBusy] = useState<Record<string, boolean>>({});

  const toggleTranslation = async (blockIndex: number, text: string) => {
    if (!attempt || !material) return;
    // 该段里出现的 __26__ 这类空 → 对应答案（词 + 字母）
    const blanks = Array.from(text.matchAll(/__(\d{1,3})__/g))
      .map((matched) => {
        const answer = blankAnswers.get(matched[1]);
        return answer && answer.word
          ? { no: matched[1], word: answer.word, letter: answer.letter }
          : null;
      })
      .filter((item): item is ParagraphBlank => item !== null);
    const signature = blanks.map((item) => `${item.no}=${item.word}`).join(",");
    const key = `${material.id}:${blockIndex}:t3:${signature || "v0"}`;
    if (translationOpen[key]) {
      setTranslationOpen((current) => ({ ...current, [key]: false }));
      return;
    }
    setTranslationOpen((current) => ({ ...current, [key]: true }));
    const stored = (attempt.paragraphTranslations ?? {})[key];
    if (stored) return;
    if (!target) {
      setMessage("先在设置里配置并启用模型服务，才能生成段落译文。");
      return;
    }
    setTranslationBusy((current) => ({ ...current, [key]: true }));
    try {
      const result = await translateParagraph(settings, target, text, blanks, (_delta, full) =>
        setTranslationLive((current) => ({ ...current, [key]: full })),
      );
      const next: Attempt = {
        ...attempt,
        paragraphTranslations: {
          ...(attempt.paragraphTranslations ?? {}),
          [key]: result.trim(),
        },
      };
      setAttempt(next);
      await saveAttempt(next);
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : String(failure);
      setMessage(`段落翻译失败：${detail}`);
      notifyError(`段落翻译失败\n${detail}`);
    } finally {
      setTranslationBusy((current) => {
        const copy = { ...current };
        delete copy[key];
        return copy;
      });
      setTranslationLive((current) => {
        const copy = { ...current };
        delete copy[key];
        return copy;
      });
    }
  };

  const retryGrading = async () => {
    if (!attempt) return;
    started.current = true;
    await runGrading({ ...attempt, status: "submitted" });
  };

  const retryAttempt = async () => {
    if (!paper) return;
    const created = await startAttempt(paper.meta.id);
    router.push(`/quiz?id=${encodeURIComponent(paper.meta.id)}&attempt=${created.id}`);
  };

  /* ------------------------------------------------------------ 滚动与切题 */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const materialRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<number, HTMLElement | null>>({});

  const focusQuestion = (targetIndex: number) => {
    setIndex(targetIndex);
    const element = cardRefs.current[targetIndex];
    if (element) element.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const goToGroupQuestion = (targetIndex: number) => {
    const previousGroup = groupIndexById.get(index) ?? -1;
    const nextGroup = groupIndexById.get(targetIndex) ?? -1;
    setIndex(targetIndex);
    if (previousGroup !== nextGroup) {
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      return;
    }
    const element = cardRefs.current[targetIndex];
    if (element) element.scrollIntoView({ block: "start", behavior: "smooth" });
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

  const grades = Object.values(attempt.grades) as QuestionGrade[];
  const score = grades.reduce((sum, grade) => sum + grade.score, 0);
  const full = totalScore(paper);
  const correct = grades.filter((grade) => grade.correct).length;
  const wrong = grades.filter((grade) => !grade.correct && grade.score === 0).length;
  const partial = grades.length - correct - wrong;
  const answeredSet = new Set(
    paper.questions
      .map((question, position) => ({ question, position }))
      .filter(({ question }) => {
        const value = attempt.answers[question.id];
        return value && value.kind !== "unanswered";
      })
      .map(({ position }) => position),
  );

  const currentQuestion = paper.questions[Math.max(0, Math.min(index, paper.questions.length - 1))];
  const currentGroupIdx = groupIndexById.get(index) ?? 0;
  const currentGroup = groups[currentGroupIdx] ?? null;
  const material =
    (currentQuestion?.materialId
      ? paper.materials.find((item) => item.id === currentQuestion.materialId)
      : null) ?? null;
  const chipItems = currentGroup
    ? currentGroup.items.map((item) => ({
        index: item.index,
        label: questionNumber(item.question, item.index),
      }))
    : [];
  const groupScore = currentGroup
    ? currentGroup.items.reduce((sum, item) => sum + (attempt.grades[item.question.id]?.score ?? 0), 0)
    : 0;
  const groupFull = currentGroup
    ? currentGroup.items.reduce((sum, item) => sum + item.question.score, 0)
    : 0;

  const renderCard = (question: Question, position: number, hideStem = false) => {
    const grade = attempt.grades[question.id];
    const status = statusOf(grade);
    const note = grade?.aiNote ?? noteLive[question.id] ?? "";
    const explanation = grade?.explanation ?? "";
    const label = questionNumber(question, position);
    const current = position === index;
    return (
      <article
        key={question.id}
        ref={(element) => {
          cardRefs.current[position] = element;
        }}
        className={`scroll-mt-2 rounded-2xl border p-4 transition ${
          current ? "border-accent/35 bg-accent/6" : "border-line bg-surface-1"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[calc(13px*var(--fs))] font-medium text-body">
            {isNumericLabel(label) ? `第 ${label} 题` : label}
          </span>
          <Badge>{QUESTION_TYPE_LABEL[question.type]}</Badge>
          <span className="text-[calc(11px*var(--fs))] text-faint">
            {grade ? `${Math.round(grade.score * 10) / 10} / ${grade.fullScore}` : "—"} 分
          </span>
          <Badge tone={status.tone}>{status.label}</Badge>
          <Spacer />
        </div>

        {hideStem ? null : (
          <div className="mt-2.5">
            <ContentBlocks content={question.stem} />
          </div>
        )}

        {/* 作答框：你的答案在上、标准答案在下 */}
        <div className="mt-3 flex flex-col gap-2">
          <div className="rounded-xl border border-line bg-field px-3 py-2">
            <div className="text-[calc(10.5px*var(--fs))] text-faint">你的答案</div>
            <div className="mt-1 whitespace-pre-wrap text-[calc(12.5px*var(--fs))] text-body/90">
              {answerDisplay(attempt.answers[question.id])}
            </div>
          </div>
          <div className="rounded-xl border border-accent/25 bg-accent/6 px-3 py-2">
            <div className="text-[calc(10.5px*var(--fs))] text-accent">标准答案</div>
            <div className="mt-1 whitespace-pre-wrap text-[calc(12.5px*var(--fs))] text-body/90">
              {expectedDisplay(question) || (question.reference.text ?? "") || "—"}
            </div>
          </div>
        </div>

        {/* 作答框下面：反馈 + 解析 + AI 讲解 */}
        <div className="mt-2.5 flex flex-col gap-2">
          {grade?.feedback ? (
            <div className="rounded-lg border border-line bg-surface-1 px-3 py-2">
              <div className="mb-1 flex items-center gap-1.5 text-[calc(10.5px*var(--fs))] text-muted">
                批改反馈
                <span className="text-faint">
                  （{grade.source === "ai" ? "AI 按题目要求与评分标准" : "自动判分"} ·{" "}
                  {Math.round(grade.score * 10) / 10}/{grade.fullScore} 分）
                </span>
              </div>
              <div className="whitespace-pre-wrap text-[calc(12.5px*var(--fs))] leading-relaxed text-muted">
                {grade.feedback}
              </div>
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
                让 AI 写讲解
              </Button>
              {!target ? (
                <span className="text-[calc(11px*var(--fs))] text-faint">（需先在设置里配置模型服务）</span>
              ) : null}
            </div>
          )}

          {note ? (
            <div className="rounded-lg border border-accent/20 bg-accent/6 px-3 py-2">
              <div className="mb-1 flex items-center gap-1.5 text-[calc(10.5px*var(--fs))] text-accent">
                AI 讲解
                <span className="text-faint">（本大题解析）</span>
                {!grade?.aiNote && noteLive[question.id] ? (
                  <span className="ml-auto animate-pulse text-faint">生成中…</span>
                ) : null}
              </div>
              <div className="whitespace-pre-wrap text-[calc(12.5px*var(--fs))] leading-relaxed text-muted">
                {note}
                {!grade?.aiNote && noteLive[question.id] ? (
                  <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-accent align-middle" />
                ) : null}
              </div>
            </div>
          ) : null}

          {question.reference.rubric.length > 0 ? (
            <div>
              <div className="mb-1 text-[calc(10.5px*var(--fs))] text-faint">评分要点</div>
              <ul className="list-inside list-disc text-[calc(12px*var(--fs))] leading-relaxed text-muted">
                {question.reference.rubric.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </article>
    );
  };

  const sectionOverview = currentGroup
    ? (attempt.sectionOverviews ?? {})[currentGroup.id] ?? sectionLive[currentGroup.id] ?? ""
    : "";
  const sectionMessage = currentGroup ? sectionStatus[currentGroup.id] ?? "" : "";

  const translationKeys = new Map<number, string>();
  if (material) {
    material.content.blocks.forEach((block, index) => {
      if (block.kind !== "paragraph") return;
      const blanks = Array.from(block.text.matchAll(/__(\d{1,3})__/g))
        .map((matched) => {
          const answer = blankAnswers.get(matched[1]);
          return answer && answer.word ? `${matched[1]}=${answer.word}` : "";
        })
        .filter(Boolean);
      translationKeys.set(index, `${material.id}:${index}:t3:${blanks.join(",") || "v0"}`);
    });
  }

  // 答题时做的高亮/批注，解析页只读展示（点击不会误触段落翻译）
  const annotationMarks: Record<number, ParagraphMark[]> = {};
  if (material) {
    for (const annotation of attempt.annotations ?? []) {
      if (annotation.scope !== material.id) continue;
      const list = annotationMarks[annotation.blockIndex] ?? [];
      list.push({
        id: annotation.id,
        start: annotation.start,
        end: annotation.end,
        hasNote: Boolean(annotation.note),
        color: annotation.color,
      });
      annotationMarks[annotation.blockIndex] = list;
    }
  }

  const translationProps: ParagraphTranslation = {
    isOpen: (blockIndex) => Boolean(translationOpen[translationKeys.get(blockIndex) ?? ""]),
    text: (blockIndex) => {
      const key = translationKeys.get(blockIndex) ?? "";
      return translationLive[key] ?? (attempt.paragraphTranslations ?? {})[key];
    },
    toggle: (blockIndex, value) => void toggleTranslation(blockIndex, value),
  };

  const groupHeader = currentGroup ? (
    <div className="flex flex-col gap-2 border-b border-line bg-panel/95 px-4 py-2.5 backdrop-blur-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="truncate text-[calc(12px*var(--fs))] font-medium text-body">
          {currentGroup.title}
        </span>
        <span className="text-[calc(10.5px*var(--fs))] text-faint">
          {currentGroup.items.length} 题 · {Math.round(groupScore * 10) / 10}/{groupFull} 分
        </span>
        {sectionBusy === currentGroup.id && sectionMessage ? (
          <span className="truncate text-[calc(10.5px*var(--fs))] text-warning">{sectionMessage}</span>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          <Button
            size="sm"
            kind="ghost"
            onClick={() => void runSectionAnalyze(currentGroup.id)}
            disabled={sectionBusy !== "" || phase === "grading"}
            title={
              target
                ? "让 AI 讲解这一大题：解题总纲 + 每道题的详细推理与选项翻译"
                : "需先在设置里配置模型服务"
            }
          >
            {sectionBusy === currentGroup.id
              ? "生成中…"
              : (attempt.sectionOverviews ?? {})[currentGroup.id]
                ? "重新讲解本大题"
                : "本大题解析"}
          </Button>
        </span>
      </div>
      <QuestionChips
        items={chipItems}
        current={index}
        answered={answeredSet}
        onPick={(targetIndex) => goToGroupQuestion(targetIndex)}
      />
      {sectionOverview || sectionMessage ? (
        <div className="rounded-lg border border-accent/20 bg-accent/6 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[calc(10.5px*var(--fs))] text-accent">
            本大题解题讲解
            <span className="text-faint">（{target?.model ?? "AI"}）</span>
            {sectionBusy === currentGroup.id ? (
              <span className="ml-auto animate-pulse text-faint">{sectionMessage || "生成中…"}</span>
            ) : null}
          </div>
          <div className="max-h-[220px] overflow-y-auto whitespace-pre-wrap text-[calc(12.5px*var(--fs))] leading-relaxed text-muted">
            {sectionOverview || sectionMessage}
            {sectionBusy === currentGroup.id && sectionOverview ? (
              <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-accent align-middle" />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-2.5">
        <Link
          href={`/paper?id=${encodeURIComponent(paper.meta.id)}`}
          className="rounded-lg border border-line px-2.5 py-1 text-[calc(12px*var(--fs))] text-muted transition hover:bg-surface-1 hover:text-body"
        >
          ← 返回
        </Link>
        <ScoreRing score={score} total={full} size={72} />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[calc(13px*var(--fs))] font-medium text-body">
              {paper.meta.title}
            </span>
            <Badge tone="success">正确 {correct}</Badge>
            <Badge tone="warning">部分正确 {partial}</Badge>
            <Badge tone="danger">错误 {wrong}</Badge>
            <Badge>{grades.length ? Math.round((correct / grades.length) * 100) : 0}% 正确率</Badge>
          </div>
          <div className="truncate text-[calc(11px*var(--fs))] text-faint">
            {message ||
              (target
                ? `批改：自动判分 + ${target.model}（AI 批改主观题）`
                : "批改：自动判分 / 关键词降级（AI 未配置）")}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" kind="secondary" onClick={() => setNavOpen(true)}>
            题目导航
          </Button>
          <Button size="sm" kind="secondary" onClick={() => void retryAttempt()}>
            再做一次
          </Button>
          {target ? (
            <Button
              size="sm"
              kind="ghost"
              onClick={() => void retryGrading()}
              disabled={phase === "grading"}
            >
              重试 AI 批改
            </Button>
          ) : null}
          <Link href="/" className="text-[calc(12px*var(--fs))] text-faint hover:text-body">
            返回题库
          </Link>
        </div>
      </header>

      <div ref={splitRef} className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-col" style={{ flex: `0 0 ${split * 100}%` }}>
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <span className="truncate text-[calc(12.5px*var(--fs))] font-medium text-body">
              {material ? material.title || "阅读材料" : "题目"}
            </span>
            {material ? (
              <span className="text-[calc(10.5px*var(--fs))] text-faint">
                {Object.values(translationBusy).some(Boolean)
                  ? "译文生成中…"
                  : "点段落可展开 / 收起中文译文"}
              </span>
            ) : (
              <span className="text-[calc(10.5px*var(--fs))] text-faint">左侧题目 · 右侧作答与解析</span>
            )}
          </div>
          <div ref={materialRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            <div className="rounded-2xl border border-line bg-surface-1 p-3">
              {material ? (
                <ContentBlocks
                  content={material.content}
                  boxed
                  annotationScope={material.id}
                  marks={annotationMarks}
                  translation={translationProps}
                />
              ) : (
                <ContentBlocks content={currentQuestion.stem} />
              )}
            </div>
          </div>
        </section>

        <div
          onPointerDown={beginSplitDrag}
          onDoubleClick={() => setSplit(0.7)}
          title="拖动调整左右宽度（双击恢复 材料 70% / 题目 30%）"
          className="group relative w-[7px] shrink-0 cursor-col-resize select-none border-x border-transparent bg-surface-1 transition hover:bg-accent/10"
        >
          <span className="absolute left-1/2 top-1/2 h-10 w-px -translate-x-1/2 -translate-y-1/2 bg-line-strong transition group-hover:bg-accent/70" />
        </div>

        <section className="flex min-w-0 flex-1 flex-col">
          {groupHeader}
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            <div className="flex flex-col gap-3">
              {(currentGroup?.items ?? [])
                .filter((item) => (material ? true : item.index === index))
                .map((item) => renderCard(item.question, item.index, !material))}
            </div>
          </div>
        </section>
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-5 py-2.5">
        <Button size="sm" kind="secondary" disabled={index === 0} onClick={() => focusQuestion(index - 1)}>
          上一题
        </Button>
        <Button
          size="sm"
          kind="secondary"
          disabled={index + 1 >= paper.questions.length}
          onClick={() => focusQuestion(index + 1)}
        >
          下一题
        </Button>
        <span className="text-[calc(11px*var(--fs))] text-faint">
          {isNumericLabel(questionNumber(currentQuestion, index))
            ? `第 ${questionNumber(currentQuestion, index)} 题`
            : questionNumber(currentQuestion, index)}
          {" · "}
          {Math.round(score * 10) / 10} / {full} 分
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Link
            href={`/paper?id=${encodeURIComponent(paper.meta.id)}`}
            className="rounded-lg border border-line px-3 py-1.5 text-[calc(12px*var(--fs))] text-muted transition hover:bg-surface-1 hover:text-body"
          >
            试卷详情
          </Link>
        </div>
      </footer>

      {navOpen ? (
        <QuestionNavigator
          paper={paper}
          attempt={attempt}
          current={index}
          onSelect={(targetIndex) => goToGroupQuestion(targetIndex)}
          onClose={() => setNavOpen(false)}
        />
      ) : null}
    </div>
  );
}

function Spacer() {
  return <span className="ml-auto" />;
}

export default function Page() {
  return (
    <Suspense fallback={<div className="px-7 py-6 text-[calc(13px*var(--fs))] text-faint">正在读取成绩…</div>}>
      <ResultPage />
    </Suspense>
  );
}
