"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { ContentBlocks, type ParagraphMark } from "@/components/content";
import { QuestionNavigator } from "@/components/navigator";
import { QuestionCard, QuestionChips, WordBank, isNumericLabel, questionNumber } from "@/components/quiz";
import { Badge, Button, EmptyState, ProgressBar } from "@/components/ui";
import { gradeObjective } from "@/lib/grading";
import { notifyError } from "@/lib/notify";
import { useStore } from "@/lib/state";
import type {
  AnnotationColor,
  Attempt,
  AnswerValue,
  Paper,
  Question,
  QuestionGrade,
  TextAnnotation,
} from "@/lib/types";
import { answerIsEmpty } from "@/lib/types";

const ANNOTATION_COLORS: { id: AnnotationColor; label: string; dot: string }[] = [
  { id: "accent", label: "绿色", dot: "bg-accent" },
  { id: "warning", label: "黄色", dot: "bg-warning" },
  { id: "info", label: "蓝色", dot: "bg-info" },
  { id: "danger", label: "红色", dot: "bg-danger" },
];

type AnnotationDraft = {
  scope: string;
  blockIndex: number;
  start: number;
  end: number;
  text: string;
  x: number;
  y: number;
};

/** 选区端点在段落里的字符偏移（段落内可能有 mark 把文本切碎，所以要遍历文本节点）。 */
function textOffsetIn(container: Element, node: Node, offset: number): number {
  if (node === container) {
    let sum = 0;
    for (let index = 0; index < offset && index < container.childNodes.length; index += 1) {
      sum += container.childNodes[index].textContent?.length ?? 0;
    }
    return sum;
  }
  let total = 0;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    if (current === node) return total + offset;
    total += current.textContent?.length ?? 0;
    current = walker.nextNode();
  }
  return total;
}

function elementOf(node: Node | null): Element | null {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE
    ? (node as Element)
    : ((node.parentElement as Element | null) ?? null);
}

function QuizPage() {
  const search = useSearchParams();
  const router = useRouter();
  const { ready, papers, attempts, saveAttempt, startAttempt } = useStore();

  const paperId = search.get("id") ?? "";
  const paper = useMemo(
    () => papers.find((item) => item.meta.id === paperId) ?? null,
    [papers, paperId],
  );

  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [index, setIndex] = useState(0);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [notice, setNotice] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const creating = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const materialRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  /* 左右分栏比例：材料占 30%（7:3），可拖分隔条调整并记住 */
  const splitRef = useRef<HTMLDivElement | null>(null);
  const [split, setSplit] = useState(0.7);
  /* ---------- 材料高亮 / 批注 ---------- */
  const [annotationDraft, setAnnotationDraft] = useState<AnnotationDraft | null>(null);
  const [noteMode, setNoteMode] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [annotationColor, setAnnotationColor] = useState<AnnotationColor>("accent");
  const [activeAnnotation, setActiveAnnotation] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const pointerRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const saved = window.localStorage.getItem("tsukuquiz.split");
    const value = saved ? Number.parseFloat(saved) : Number.NaN;
    if (Number.isFinite(value)) setSplit(Math.min(0.82, Math.max(0.25, value)));
  }, []);

  useEffect(() => {
    window.localStorage.setItem("tsukuquiz.split", String(split));
  }, [split]);

  const beginSplitDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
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

  /* 取当前作答：URL 指定 → 进行中 → 新开一次 */
  useEffect(() => {
    if (!ready || !paper || attempt) return;
    const wanted = search.get("attempt");
    const candidates = attempts
      .filter((item) => item.paperId === paper.meta.id)
      .sort((a, b) => b.startedAt - a.startedAt);
    const found = wanted
      ? candidates.find((item) => item.id === wanted)
      : candidates.find((item) => item.status === "in_progress");
    if (found) {
      setAttempt(found);
      setIndex(Math.max(0, Math.min(found.currentIndex, paper.questions.length - 1)));
      return;
    }
    if (creating.current) return;
    creating.current = true;
    void startAttempt(paper.meta.id).then((created) => {
      setAttempt(created);
      setIndex(0);
    });
  }, [ready, paper, attempt, attempts, search, startAttempt]);

  /* 已交卷的作答直接看成绩 */
  useEffect(() => {
    if (paper && attempt && attempt.status !== "in_progress") {
      router.replace(
        `/result?id=${encodeURIComponent(paper.meta.id)}&attempt=${attempt.id}`,
      );
    }
  }, [attempt, paper, router]);

  const flushSave = useCallback(
    (next: Attempt) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void saveAttempt(next);
      }, 240);
    },
    [saveAttempt],
  );

  const commit = useCallback(
    (next: Attempt) => {
      setAttempt(next);
      flushSave(next);
    },
    [flushSave],
  );

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  /* 交卷确认：Esc 收回 */
  useEffect(() => {
    if (!confirmSubmit) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmSubmit(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmSubmit]);

  /* 离开页面/刷新前把最后一次作答落库（防抖窗口内关页面不会丢） */
  const latestAttempt = useRef<Attempt | null>(null);
  useEffect(() => {
    latestAttempt.current = attempt;
  }, [attempt]);
  useEffect(() => {
    const flush = () => {
      if (latestAttempt.current) void saveAttempt(latestAttempt.current);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [saveAttempt]);

  const total = paper?.questions.length ?? 0;
  const question: Question | undefined = paper?.questions[index];
  const answeredCount = attempt
    ? Object.keys(attempt.answers).filter((id) => !answerIsEmpty(attempt.answers[id])).length
    : 0;

  const siblings = useMemo(() => {
    if (!paper || !question || !question.materialId) return [];
    const result: number[] = [];
    paper.questions.forEach((item, position) => {
      if (item.materialId === question.materialId) result.push(position);
    });
    return result;
  }, [paper, question]);

  const material = useMemo(() => {
    if (!paper || !question?.materialId) return null;
    return paper.materials.find((item) => item.id === question.materialId) ?? null;
  }, [paper, question]);

  /* ---------- 材料高亮 / 批注：选中 → 浮层；右键也能呼出 ---------- */
  const annotations = useMemo<TextAnnotation[]>(
    () => (attempt?.annotations ?? []).filter((item) => item.scope === material?.id),
    [attempt?.annotations, material?.id],
  );

  const marksByBlock = useMemo(() => {
    const map: Record<number, ParagraphMark[]> = {};
    for (const annotation of annotations) {
      const list = map[annotation.blockIndex] ?? [];
      list.push({
        id: annotation.id,
        start: annotation.start,
        end: annotation.end,
        hasNote: Boolean(annotation.note),
        color: annotation.color,
      });
      map[annotation.blockIndex] = list;
    }
    return map;
  }, [annotations]);

  const persistAnnotations = (next: TextAnnotation[]) => {
    if (!attempt) return;
    commit({ ...attempt, annotations: next });
  };

  const captureSelection = (fallback?: { x: number; y: number }) => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const startBlock = elementOf(range.startContainer)?.closest("[data-block]");
    const endBlock = elementOf(range.endContainer)?.closest("[data-block]");
    if (!startBlock || !endBlock) return;
    if (startBlock !== endBlock) {
      notifyError("暂时只支持在同一段里选中后标注（跨段落的选择请分段标）");
      return;
    }
    const text = selection.toString().replace(/\s+/g, " ").trim();
    if (!text) return;
    const start = textOffsetIn(startBlock, range.startContainer, range.startOffset);
    const end = textOffsetIn(startBlock, range.endContainer, range.endOffset);
    const rect = range.getBoundingClientRect();
    setAnnotationDraft({
      scope: startBlock.getAttribute("data-scope") ?? "",
      blockIndex: Number(startBlock.getAttribute("data-block")),
      start: Math.min(start, end),
      end: Math.max(start, end),
      text,
      x: fallback?.x ?? rect.left + rect.width / 2,
      y: (fallback?.y ?? rect.bottom) + 8,
    });
    setNoteMode(false);
    setNoteText("");
  };

  const addAnnotation = (withNote: boolean) => {
    if (!annotationDraft) return;
    const annotation: TextAnnotation = {
      id: `ann-${Date.now().toString(36)}-${Math.round(Math.random() * 1e4)}`,
      scope: annotationDraft.scope,
      blockIndex: annotationDraft.blockIndex,
      start: annotationDraft.start,
      end: annotationDraft.end,
      text: annotationDraft.text,
      note: withNote ? noteText.trim() || undefined : undefined,
      color: annotationColor,
      createdAt: Date.now(),
    };
    persistAnnotations([...annotations, annotation]);
    setAnnotationDraft(null);
    setNoteMode(false);
    setNoteText("");
    window.getSelection()?.removeAllRanges();
  };

  const recolorAnnotation = (id: string, color: AnnotationColor) => {
    persistAnnotations(
      annotations.map((item) => (item.id === id ? { ...item, color } : item)),
    );
  };

  const removeAnnotation = (id: string) => {
    persistAnnotations(annotations.filter((item) => item.id !== id));
    setActiveAnnotation(null);
  };

  const clearAnnotations = () => {
    if (!attempt) return;
    const rest = (attempt.annotations ?? []).filter((item) => item.scope !== material?.id);
    commit({ ...attempt, annotations: rest });
    setActiveAnnotation(null);
    setAnnotationDraft(null);
  };

  /* Esc 收起标注浮层 */
  useEffect(() => {
    if (!annotationDraft && !activeAnnotation) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setAnnotationDraft(null);
      setNoteMode(false);
      setActiveAnnotation(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [annotationDraft, activeAnnotation]);

  const narrowPane = 1 - split < 0.45;

  const bank = useMemo(() => {
    if (!paper || siblings.length === 0) return [];
    for (const position of siblings) {
      const item = paper.questions[position];
      if (item.type === "fill_blank" && item.options.length > 0) return item.options;
    }
    return [];
  }, [paper, siblings]);

  const chipItems = useMemo(() => {
    if (!paper) return [];
    return siblings.map((position) => ({
      index: position,
      label: questionNumber(paper.questions[position], position),
    }));
  }, [paper, siblings]);

  const answeredIndices = useMemo(() => {
    const set = new Set<number>();
    if (!paper || !attempt) return set;
    paper.questions.forEach((item, position) => {
      const value = attempt.answers[item.id];
      if (value && value.kind !== "unanswered") set.add(position);
    });
    return set;
  }, [paper, attempt]);

  const goTo = useCallback(
    (target: number, options?: { scroll?: boolean }) => {
      if (!paper || !attempt) return;
      const clamped = Math.max(0, Math.min(total - 1, target));
      const previous = paper.questions[index]?.materialId ?? "";
      const next = paper.questions[clamped]?.materialId ?? "";
      setIndex(clamped);
      commit({ ...attempt, currentIndex: clamped });
      if (options?.scroll === false) return;
      if (previous !== next) {
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
        if (materialRef.current) materialRef.current.scrollTop = 0;
        return;
      }
      const element = cardRefs.current[clamped];
      if (element) element.scrollIntoView({ block: "start", behavior: "smooth" });
    },
    [attempt, commit, index, paper, total],
  );

  const setAnswer = (questionId: string, value: AnswerValue) => {
    if (!attempt) return;
    commit({ ...attempt, answers: { ...attempt.answers, [questionId]: value } });
  };

  const pickWord = (optionId: string) => {
    if (!attempt || !paper || !question) return;
    const current = paper.questions[index];
    if (current.type !== "fill_blank") {
      setNotice("先点选一道填空题，再点词条");
      return;
    }
    const blanks = Math.max(1, current.blanks.length);
    const existing = attempt.answers[current.id];
    const lines = existing?.kind === "text" ? existing.text.split("\n") : [];
    const next = Array.from({ length: blanks }, (_, position) => lines[position] ?? "");
    const emptyIndex = next.findIndex((line) => line.trim().length === 0);
    next[emptyIndex >= 0 ? emptyIndex : 0] = optionId;
    setNotice("");
    setAnswer(current.id, { kind: "text", text: next.join("\n") });
  };

  const toggleFlag = () => {
    if (!attempt || !question) return;
    const flagged = attempt.flagged.includes(question.id)
      ? attempt.flagged.filter((id) => id !== question.id)
      : [...attempt.flagged, question.id];
    commit({ ...attempt, flagged });
  };

  const clearCurrent = () => {
    if (!attempt || !question) return;
    const answers = { ...attempt.answers };
    delete answers[question.id];
    commit({ ...attempt, answers });
    setNotice("已清空本题作答");
  };

  const jumpToUnanswered = () => {
    if (!paper || !attempt) return;
    const position = paper.questions.findIndex((item) => {
      const value = attempt.answers[item.id];
      return !value || value.kind === "unanswered";
    });
    if (position < 0) {
      setNotice("所有题目都已作答");
      return;
    }
    setNotice("");
    goTo(position);
  };

  const submit = async () => {
    if (!paper || !attempt) return;
    const grades: Record<string, QuestionGrade> = {};
    for (const item of paper.questions) {
      const grade = gradeObjective(item, attempt.answers[item.id]);
      if (grade) grades[item.id] = grade;
    }
    const next: Attempt = {
      ...attempt,
      status: "submitted",
      submittedAt: Date.now(),
      elapsedMs: Math.max(0, Date.now() - attempt.startedAt),
      grades,
    };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    await saveAttempt(next);
    router.push(`/result?id=${encodeURIComponent(paper.meta.id)}&attempt=${next.id}`);
  };

  if (!ready || !paper) {
    return (
      <div className="px-7 py-6 text-[calc(13px*var(--fs))] text-faint">
        {ready ? "找不到这份试卷" : "正在读取试卷…"}
      </div>
    );
  }

  if (!attempt || !question) {
    return (
      <div className="px-7 py-6">
        <EmptyState
          title="正在准备作答…"
          hint="如果一直停在这里，回到详情页重新开始一次。"
          action={
            <Link href={`/paper?id=${encodeURIComponent(paper.meta.id)}`} className="text-[calc(13px*var(--fs))] text-accent">
              返回详情
            </Link>
          }
        />
      </div>
    );
  }

  const flagged = attempt.flagged.includes(question.id);
  const unanswered = total - answeredCount;
  const inGroup = siblings.length > 0 && !!material;

  const header = (
    <header className="flex items-center gap-3 border-b border-line px-5 py-2.5">
      <Link
        href={`/paper?id=${encodeURIComponent(paper.meta.id)}`}
        className="rounded-lg border border-line px-2.5 py-1 text-[calc(12px*var(--fs))] text-muted transition hover:bg-surface-1 hover:text-body"
      >
        ← 返回
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="text-[calc(13px*var(--fs))] font-medium text-body">
            {isNumericLabel(questionNumber(question, index))
              ? `第 ${questionNumber(question, index)} 题`
              : questionNumber(question, index)}
          </span>
          <span className="text-[calc(11px*var(--fs))] text-faint">· 共 {total} 题 · 已答 {answeredCount} 题</span>
          {flagged ? <Badge tone="warning">已标记</Badge> : null}
          <span className="ml-auto truncate text-[calc(11px*var(--fs))] text-faint">{paper.meta.title}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setNavOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-line bg-surface-1 px-2.5 py-1 text-[calc(11.5px*var(--fs))] text-muted transition hover:border-line-strong hover:bg-surface-2 hover:text-body"
              title="打开题目导航"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
              题目导航
            </button>
          </div>
        </div>
        <ProgressBar value={total ? answeredCount / total : 0} height={4} />
      </div>
    </header>
  );

  const footer = (
    <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-2.5">
      <Button kind="secondary" size="sm" disabled={index === 0} onClick={() => goTo(index - 1)}>
        上一题
      </Button>
      <Button
        kind="secondary"
        size="sm"
        disabled={index + 1 >= total}
        onClick={() => goTo(index + 1)}
      >
        下一题
      </Button>
      <Button kind="ghost" size="sm" onClick={toggleFlag}>
        {flagged ? "取消标记" : "标记"}
      </Button>
      <Button kind="ghost" size="sm" onClick={clearCurrent}>
        清空本题
      </Button>
      {notice ? <span className="text-[calc(11px*var(--fs))] text-warning">{notice}</span> : null}
      <div className="ml-auto flex items-center gap-2">
        <Button kind="ghost" size="sm" onClick={jumpToUnanswered}>
          跳到未答
        </Button>
        <Button
          kind="primary"
          size="sm"
          onClick={() => {
            if (unanswered > 0) {
              setConfirmSubmit(true);
              return;
            }
            void submit();
          }}
        >
          交卷
        </Button>
      </div>
    </footer>
  );

  /* 交卷确认：浮在底部操作栏上方，不塞进题目列表 */
  const confirmOverlay = confirmSubmit ? (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="继续作答"
        onClick={() => setConfirmSubmit(false)}
        className="absolute inset-x-0 bottom-[56px] top-0 cursor-default bg-scrim backdrop-blur-[1px]"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-[66px] flex justify-center px-4">
        <div className="pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-xl border border-warning/35 bg-panel-2/95 px-4 py-3 shadow-[var(--shadow-strong)] backdrop-blur">
          <span className="mt-[2px] grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-warning/30 bg-warning/12 text-warning">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 9v5M12 17h.01" />
              <path d="M10.3 4.3 2.6 18a1.6 1.6 0 0 0 1.4 2.4h16a1.6 1.6 0 0 0 1.4-2.4L13.7 4.3a1.6 1.6 0 0 0-2.8 0Z" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[calc(13px*var(--fs))] font-medium text-warning">还有 {unanswered} 题未作答</div>
            <div className="mt-1 text-[calc(11.5px*var(--fs))] text-faint">
              可以先补完再交卷；直接交卷时未作答的题按 0 分计。
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button kind="ghost" size="sm" onClick={() => setConfirmSubmit(false)}>
              继续作答
            </Button>
            <Button kind="danger" size="sm" onClick={() => void submit()}>
              确定交卷
            </Button>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="flex h-screen flex-col">
      {header}
      <div ref={splitRef} className="flex min-h-0 flex-1">
        {inGroup && material ? (
          <>
            <section
              className="flex min-w-0 flex-col"
              style={{ flex: `0 0 ${split * 100}%` }}
            >
              <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
                <span className="truncate text-[calc(12.5px*var(--fs))] font-medium text-body">
                  {material.title || "阅读材料"}
                </span>
                <span className="shrink-0 text-[calc(10px*var(--fs))] text-faint">
                  {annotations.length > 0 ? `${annotations.length} 处标注` : "选中文字可高亮 / 批注"}
                </span>
                {annotations.length > 0 ? (
                  <button
                    type="button"
                    onClick={clearAnnotations}
                    className="ml-auto shrink-0 rounded-md px-1.5 py-0.5 text-[calc(10px*var(--fs))] text-faint transition hover:text-danger"
                    title="清空这篇材料上的所有高亮与批注"
                  >
                    清空标注
                  </button>
                ) : null}
              </div>
              <div
                ref={materialRef}
                className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
                onMouseDown={(event) => {
                  pointerRef.current = { x: event.clientX, y: event.clientY };
                }}
                onMouseUp={() => {
                  window.setTimeout(() => captureSelection(), 0);
                }}
                onContextMenu={(event) => {
                  const markElement = (event.target as HTMLElement).closest(
                    "[data-annotation-id]",
                  );
                  if (markElement) {
                    event.preventDefault();
                    setActiveAnnotation({
                      id: markElement.getAttribute("data-annotation-id") ?? "",
                      x: event.clientX,
                      y: event.clientY,
                    });
                    return;
                  }
                  const selection = window.getSelection();
                  if (selection && !selection.isCollapsed) {
                    event.preventDefault();
                    captureSelection({ x: event.clientX, y: event.clientY });
                  }
                }}
                onClick={(event) => {
                  const markElement = (event.target as HTMLElement).closest(
                    "[data-annotation-id]",
                  );
                  if (!markElement) return;
                  setActiveAnnotation({
                    id: markElement.getAttribute("data-annotation-id") ?? "",
                    x: pointerRef.current.x || event.clientX,
                    y: pointerRef.current.y || event.clientY,
                  });
                }}
              >
                <div className="rounded-2xl border border-line bg-surface-2 p-3">
                  <ContentBlocks
                    content={material.content}
                    boxed
                    annotationScope={material.id}
                    marks={marksByBlock}
                    onAnnotationClick={(id) =>
                      setActiveAnnotation({
                        id,
                        x: pointerRef.current.x || window.innerWidth / 2,
                        y: pointerRef.current.y || window.innerHeight / 2,
                      })
                    }
                  />
                </div>
              </div>
            </section>

            <div
              onPointerDown={beginSplitDrag}
              onDoubleClick={() => setSplit(0.7)}
              title="拖动调整左右宽度（双击恢复 材料 70% / 题目 30%）"
              className="group relative w-[7px] shrink-0 cursor-col-resize select-none border-x border-transparent bg-surface-2 transition hover:bg-accent/10"
            >
              <span className="absolute left-1/2 top-1/2 h-10 w-px -translate-x-1/2 -translate-y-1/2 bg-line-strong transition group-hover:bg-accent/70" />
            </div>

            <section className="flex min-w-0 flex-1 flex-col">
              <div className="flex flex-col gap-2 border-b border-line bg-panel/95 px-4 py-2.5 backdrop-blur-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">材料题 · 共 {siblings.length} 小题</Badge>
                  {chipItems.length > 0 ? (
                    <span className="text-[calc(11px*var(--fs))] text-faint">
                      第 {chipItems[0].label}–{chipItems[chipItems.length - 1].label} 题
                    </span>
                  ) : null}
                  <span className="ml-auto text-[calc(11px*var(--fs))] text-faint">点题号跳转</span>
                </div>
                <QuestionChips
                  items={chipItems}
                  current={index}
                  answered={answeredIndices}
                  onPick={(target) => goTo(target)}
                />
                {bank.length > 0 ? <WordBank options={bank} onPick={pickWord} /> : null}
              </div>
              <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                <div className="flex flex-col gap-3">
                  {siblings.map((position) => {
                    const item = paper.questions[position];
                    return (
                      <QuestionCard
                        key={item.id}
                        question={item}
                        index={position}
                        answer={attempt.answers[item.id]}
                        narrow={narrowPane}
                        current={position === index}
                        cardRef={(element) => {
                          cardRefs.current[position] = element;
                        }}
                        onAnswer={(value) => setAnswer(item.id, value)}
                        onFocus={() => {
                          if (position !== index) goTo(position, { scroll: false });
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            </section>
          </>
        ) : (
          <section className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
            <div className="mx-auto flex max-w-3xl flex-col gap-3">
              <QuestionCard
                question={question}
                index={index}
                answer={attempt.answers[question.id]}
                current
                onAnswer={(value) => setAnswer(question.id, value)}
                onFocus={() => undefined}
              />
              <p className="text-[calc(11px*var(--fs))] text-faint">
                提示：主观题（简答/论述）交卷后由配置好的模型服务批改；未配置时按评分要点做关键词降级批改。
              </p>
            </div>
          </section>
        )}
      </div>
      {footer}
      {annotationDraft ? (
        <div
          className="fixed z-[75] w-[380px] rounded-2xl border border-line-strong bg-panel px-4 py-3 shadow-[var(--shadow-strong)]"
          style={{
            left: Math.min(
              Math.max(12, annotationDraft.x - 190),
              Math.max(12, window.innerWidth - 396),
            ),
            top: Math.min(annotationDraft.y, Math.max(12, window.innerHeight - 200)),
          }}
        >
          {noteMode ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[calc(10.5px*var(--fs))] text-faint">
                  给「{annotationDraft.text.slice(0, 16)}
                  {annotationDraft.text.length > 16 ? "…" : ""}」写批注
                </span>
                <ColorSwatches value={annotationColor} onChange={setAnnotationColor} />
              </div>
              <textarea
                autoFocus
                rows={3}
                value={noteText}
                onChange={(event) => setNoteText(event.target.value)}
                placeholder="例如：定位句；转折后才是重点；同义替换 potential→possible"
                className={`${"w-full resize-y rounded-lg border border-line bg-field px-2.5 py-1.5 text-[calc(12px*var(--fs))] text-body outline-none placeholder:text-faint focus:border-accent/50"}`}
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  kind="ghost"
                  onClick={() => {
                    setAnnotationDraft(null);
                    setNoteMode(false);
                  }}
                >
                  取消
                </Button>
                <Button kind="primary" onClick={() => addAnnotation(true)}>
                  保存批注
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[calc(11px*var(--fs))] text-faint">
                  已选 {annotationDraft.text.length} 字
                </span>
                <ColorSwatches value={annotationColor} onChange={setAnnotationColor} />
              </div>
              <div className="flex items-center justify-end gap-2">
              <Button kind="primary" onClick={() => addAnnotation(false)}>
                高亮
              </Button>
              <Button kind="secondary" onClick={() => setNoteMode(true)}>
                批注
              </Button>
              <button
                type="button"
                onClick={() => setAnnotationDraft(null)}
                className="shrink-0 rounded-md px-1.5 text-[calc(13px*var(--fs))] text-faint transition hover:text-body"
              >
                ×
              </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
      {activeAnnotation ? (() => {
        const annotation = annotations.find((item) => item.id === activeAnnotation.id);
        if (!annotation) return null;
        return (
          <div
            className="fixed z-[75] w-[300px] rounded-xl border border-warning/35 bg-panel px-3 py-2.5 shadow-[var(--shadow-strong)]"
            style={{
              left: Math.min(
                Math.max(12, activeAnnotation.x - 150),
                Math.max(12, window.innerWidth - 318),
              ),
              top: Math.min(activeAnnotation.y + 10, Math.max(12, window.innerHeight - 180)),
            }}
          >
            <div className="text-[calc(10.5px*var(--fs))] text-warning">
              {annotation.note ? "批注" : "高亮"}
              <span className="ml-1 text-faint">
                「{annotation.text.slice(0, 18)}
                {annotation.text.length > 18 ? "…" : ""}」
              </span>
            </div>
            <div className="mt-1 max-h-[110px] overflow-y-auto whitespace-pre-wrap text-[calc(12px*var(--fs))] leading-relaxed text-muted">
              {annotation.note || "（只是高亮，没有文字批注）"}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <ColorSwatches
                value={annotation.color ?? "accent"}
                onChange={(color) => recolorAnnotation(annotation.id, color)}
              />
              <span className="ml-auto" />
              <Button size="sm" kind="danger" onClick={() => removeAnnotation(annotation.id)}>
                删除
              </Button>
              <Button size="sm" kind="ghost" onClick={() => setActiveAnnotation(null)}>
                关闭
              </Button>
            </div>
          </div>
        );
      })() : null}
      {confirmOverlay}
      {navOpen ? (
        <QuestionNavigator
          paper={paper}
          attempt={attempt}
          current={index}
          onSelect={(target) => goTo(target)}
          onClose={() => setNavOpen(false)}
        />
      ) : null}
    </div>
  );
}

function ColorSwatches({
  value,
  onChange,
}: {
  value: AnnotationColor;
  onChange: (color: AnnotationColor) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {ANNOTATION_COLORS.map((item) => (
        <button
          key={item.id}
          type="button"
          title={item.label}
          aria-label={item.label}
          onClick={() => onChange(item.id)}
          className={`grid h-6 w-6 place-items-center rounded-full ${item.dot} text-[11px] font-semibold text-black/70 transition ${
            value === item.id
              ? "scale-110 ring-2 ring-line-strong ring-offset-2 ring-offset-[var(--panel)]"
              : "opacity-65 hover:opacity-100"
          }`}
        >
          {value === item.id ? "✓" : ""}
        </button>
      ))}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="px-7 py-6 text-[calc(13px*var(--fs))] text-faint">正在载入试卷…</div>}>
      <QuizPage />
    </Suspense>
  );
}
