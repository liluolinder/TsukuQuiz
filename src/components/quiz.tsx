"use client";

import { useEffect, useRef } from "react";
import { ContentBlocks } from "@/components/content";
import { Badge } from "@/components/ui";
import {
  DIFFICULTY_LABEL,
  QUESTION_TYPE_LABEL,
  answerIsEmpty,
  type AnswerValue,
  type ChoiceOption,
  type Question,
} from "@/lib/types";

export function optionLetter(index: number): string {
  if (index >= 0 && index < 26) return String.fromCharCode(65 + index);
  return String(index + 1);
}

/** 题号：题干自带原卷题号（如「36. …」或「第 26 空：…」）时用它，否则用卷内序号。 */
export function questionNumber(question: Question, index: number): string {
  const text = question.stem.blocks
    .map((block) => (block.kind === "paragraph" || block.kind === "quote" ? block.text : ""))
    .join(" ")
    .trim();
  const leading = text.match(/^(\d{1,3})\s*[.．、]/);
  if (leading) return leading[1];
  const blank = text.match(/第\s*(\d{1,3})\s*[空题]/);
  if (blank) return blank[1];
  return String(index + 1);
}

/** 词库：选词填空的候选词，点击把**选项字母**填入当前小题（考试就是填字母）。 */
export function WordBank({
  options,
  onPick,
}: {
  options: ChoiceOption[];
  onPick: (optionId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-medium text-muted">词库</span>
        <span className="text-[10.5px] text-faint">点字母填入当前空</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-1.5">
        {options.map((option, index) => {
          const text = option.content.blocks
            .map((block) => (block.kind === "paragraph" || block.kind === "quote" ? block.text : ""))
            .join("");
          const letter = option.id || optionLetter(index);
          return (
            <button
              key={option.id || index}
              type="button"
              onClick={() => onPick(letter)}
              title={`把选项 ${letter}（${text}）填入当前空`}
              className="group/chip flex h-8 min-w-0 items-center gap-1.5 rounded-lg border border-line bg-white/4 px-1.5 text-left text-[11.5px] text-muted transition hover:border-accent/40 hover:bg-accent/10 hover:text-accent"
            >
              <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md bg-white/8 text-[10.5px] text-body/80 transition group-hover/chip:bg-accent/25 group-hover/chip:text-accent">
                {letter}
              </span>
              <span className="truncate">{text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 小题题号（点击滚动到该小题）。 */
export function QuestionChips({
  items,
  current,
  answered,
  onPick,
}: {
  items: { index: number; label: string }[];
  current: number;
  answered: Set<number>;
  onPick: (index: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[11px] font-medium text-muted">小题</span>
      {items.map((item) => {
        const active = item.index === current;
        return (
          <button
            key={item.index}
            type="button"
            onClick={() => onPick(item.index)}
            className={`relative h-7 min-w-7 rounded-lg border px-2 text-[12px] transition ${
              active
                ? "border-accent/50 bg-accent/15 text-accent"
                : "border-line bg-white/4 text-muted hover:border-line-strong hover:text-body"
            }`}
            title={`第 ${item.label} 题${answered.has(item.index) ? "（已答）" : ""}`}
          >
            {item.label}
            {answered.has(item.index) ? (
              <span
                className={`absolute right-1 top-1 h-1 w-1 rounded-full ${active ? "bg-accent" : "bg-accent/70"}`}
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function ChoiceAnswer({
  question,
  answer,
  narrow,
  onChange,
}: {
  question: Question;
  answer: AnswerValue | undefined;
  narrow?: boolean;
  onChange: (next: AnswerValue) => void;
}) {
  const selected = answer?.kind === "choices" ? answer.values : [];
  const multiple = question.type === "multiple_choice";
  const texts = question.options.map((option) =>
    option.content.blocks
      .map((block) => (block.kind === "paragraph" || block.kind === "quote" ? block.text : ""))
      .join(" "),
  );
  // 选项多、内容短（如段落匹配 A–P 段）时用网格，避免长列表刷屏
  const compact =
    question.options.length > 6 || texts.every((text) => text.trim().length <= 12);
  const columns = narrow
    ? "grid-cols-2"
    : question.options.length > 12
      ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6"
      : "grid-cols-2 sm:grid-cols-4";

  const toggle = (optionId: string) => {
    if (multiple) {
      onChange({
        kind: "choices",
        values: selected.includes(optionId)
          ? selected.filter((id) => id !== optionId)
          : [...selected, optionId],
      });
      return;
    }
    onChange({ kind: "choices", values: [optionId] });
  };

  if (compact) {
    return (
      <div className={`grid gap-1.5 ${columns}`}>
        {question.options.map((option, index) => {
          const active = selected.includes(option.id);
          return (
            <button
              key={option.id || index}
              type="button"
              onClick={() => toggle(option.id)}
              className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                active
                  ? "border-accent/50 bg-accent/12 text-accent"
                  : "border-line bg-white/3 text-body/85 hover:border-line-strong hover:bg-white/6"
              }`}
            >
              <span
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border text-[11px] ${
                  active
                    ? multiple
                      ? "border-accent/60 bg-accent/25 text-accent"
                      : "border-accent/60 bg-accent text-[#04120b]"
                    : "border-line text-faint"
                }`}
              >
                {option.id || optionLetter(index)}
              </span>
              <span className="truncate text-[12.5px]">{texts[index] || "选项"}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {question.options.map((option, index) => {
        const active = selected.includes(option.id);
        return (
          <button
            key={option.id || index}
            type="button"
            onClick={() => toggle(option.id)}
            className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
              active
                ? "border-accent/50 bg-accent/10"
                : "border-line bg-white/3 hover:border-line-strong hover:bg-white/6"
            }`}
          >
            <span
              className={`mt-[1px] grid h-5 w-5 shrink-0 place-items-center rounded-md border text-[11px] ${
                active
                  ? multiple
                    ? "border-accent/60 bg-accent/25 text-accent"
                    : "border-accent/60 bg-accent text-[#04120b]"
                  : "border-line text-faint"
              }`}
            >
              {option.id || optionLetter(index)}
            </span>
            <span className="flex-1 text-[13.5px] leading-relaxed text-body/90">
              <ContentBlocks content={option.content} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function JudgeAnswer({
  answer,
  onChange,
}: {
  answer: AnswerValue | undefined;
  onChange: (next: AnswerValue) => void;
}) {
  const picked = answer?.kind === "judge" ? answer.value : null;
  return (
    <div className="flex gap-2">
      {[
        { value: true, label: "正确" },
        { value: false, label: "错误" },
      ].map((item) => {
        const active = picked === item.value;
        return (
          <button
            key={String(item.value)}
            type="button"
            onClick={() => onChange({ kind: "judge", value: item.value })}
            className={`flex-1 rounded-xl border px-3 py-2.5 text-[13px] transition ${
              active
                ? "border-accent/50 bg-accent/12 text-accent"
                : "border-line bg-white/3 text-muted hover:border-line-strong hover:text-body"
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function FillBlankAnswer({
  question,
  answer,
  onChange,
}: {
  question: Question;
  answer: AnswerValue | undefined;
  onChange: (next: AnswerValue) => void;
}) {
  const lines = answer?.kind === "text" ? answer.text.split("\n") : [];
  const blanks = question.blanks.length > 0 ? question.blanks : [{ id: "1", label: "第 1 空" }];
  const withBank = question.options.length > 0;
  return (
    <div className="flex flex-col gap-2">
      {blanks.map((blank, index) => (
        <input
          key={blank.id || index}
          value={lines[index] ?? ""}
          onChange={(event) => {
            const next = [...blanks].map((_, position) => lines[position] ?? "");
            next[index] = event.target.value;
            onChange({ kind: "text", text: next.join("\n") });
          }}
          placeholder={withBank ? "填写选项字母（如 B）" : "填写答案（自动判分对大小写和首尾空白不敏感）"}
          className="w-full rounded-lg border border-line bg-black/30 px-3 py-2.5 text-[13.5px] tracking-wide text-body outline-none transition placeholder:text-faint focus:border-accent/50 focus:ring-2 focus:ring-accent/12"
        />
      ))}
    </div>
  );
}

function TextAnswer({
  question,
  answer,
  onChange,
}: {
  question: Question;
  answer: AnswerValue | undefined;
  onChange: (next: AnswerValue) => void;
}) {
  const value = answer?.kind === "text" ? answer.text : "";
  const target = question.type === "essay" ? 180 : 40;
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        value={value}
        onChange={(event) => onChange({ kind: "text", text: event.target.value })}
        rows={question.type === "essay" ? 12 : 6}
        placeholder={question.type === "essay" ? "在这里写下你的答案…（交卷后由 AI 批改）" : "写出关键要点…"}
        className="w-full resize-y rounded-xl border border-line bg-black/30 px-3.5 py-3 text-[13.5px] leading-[1.8] text-body outline-none transition placeholder:text-faint focus:border-accent/50 focus:ring-2 focus:ring-accent/12"
      />
      <div className="flex items-center justify-between text-[11px] text-faint">
        <span>交卷后按评分要点批改</span>
        <span>
          {words} 词{question.type === "essay" ? ` · 建议 ≥ ${target}` : ""}
        </span>
      </div>
    </div>
  );
}

/** 一道题：题号徽标 + 题干 + 作答区。 */
export function QuestionCard({
  question,
  index,
  answer,
  current,
  narrow,
  cardRef,
  onAnswer,
  onFocus,
}: {
  question: Question;
  index: number;
  answer: AnswerValue | undefined;
  current: boolean;
  narrow?: boolean;
  cardRef?: (element: HTMLDivElement | null) => void;
  onAnswer: (next: AnswerValue) => void;
  onFocus: () => void;
}) {
  const answered = !answerIsEmpty(answer);
  return (
    <div
      ref={cardRef}
      onFocusCapture={onFocus}
      onPointerDown={onFocus}
      className={`scroll-mt-2 rounded-2xl border p-4 transition ${
        current ? "border-accent/35 bg-accent/6" : "border-line bg-white/[0.025]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium text-body">第 {questionNumber(question, index)} 题</span>
        <Badge>{QUESTION_TYPE_LABEL[question.type]}</Badge>
        <span className="text-[11px] text-faint">{DIFFICULTY_LABEL[question.difficulty]}</span>
        <span className="text-[11px] text-faint">{question.score} 分</span>
        {answered ? <Badge tone="success">已答</Badge> : null}
      </div>

      <div className="mt-2.5">
        <ContentBlocks content={question.stem} />
      </div>

      <div className="mt-3">
        {question.type === "single_choice" || question.type === "multiple_choice" ? (
          <ChoiceAnswer question={question} answer={answer} narrow={narrow} onChange={onAnswer} />
        ) : question.type === "true_false" ? (
          <JudgeAnswer answer={answer} onChange={onAnswer} />
        ) : question.type === "fill_blank" ? (
          <FillBlankAnswer question={question} answer={answer} onChange={onAnswer} />
        ) : (
          <TextAnswer question={question} answer={answer} onChange={onAnswer} />
        )}
      </div>
    </div>
  );
}

/** 文本作答的自动保存（滚动、切题时把草稿落库）。 */
export function useDebouncedSave(callback: () => void, delay: number, key: string) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return useRef(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void key;
      callback();
    }, delay);
  }).current;
}
