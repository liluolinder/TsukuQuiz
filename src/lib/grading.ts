/** 客观题自动判分（与 TsukuQuiz 的 flow.cj 规则一致）。 */

import type { AnswerValue, Question, QuestionGrade } from "./types";
import { isObjective, richTextText } from "./types";

/** 填空/文本答案归一化：去空白与常见标点，ASCII 转小写。 */
export function normalizeText(text: string): string {
  const drop = new Set([
    " ",
    "\t",
    "\r",
    "\n",
    "\u3000",
    "，",
    ",",
    "。",
    ".",
    "、",
    "；",
    ";",
    "：",
    ":",
    '"',
    "'",
    "“",
    "”",
    "‘",
    "’",
  ]);
  let result = "";
  for (const rune of text.toLowerCase()) {
    if (!drop.has(rune)) result += rune;
  }
  return result;
}

function expectedLabel(question: Question): string {
  switch (question.type) {
    case "single_choice":
    case "multiple_choice":
      return question.reference.choiceIds.join("、");
    case "true_false":
      return question.reference.judge ? "正确" : "错误";
    case "fill_blank":
      return question.reference.text.split("\n").join("；");
    default:
      return "";
  }
}

function makeGrade(
  question: Question,
  score: number,
  correct: boolean,
  feedback: string,
  expected: string,
): QuestionGrade {
  return {
    questionId: question.id,
    score,
    fullScore: question.score,
    correct,
    source: "auto",
    feedback,
    confidence: 1,
    expected,
    explanation: question.reference.explanation ?? "",
    explanationSource: question.reference.explanation ? "paper" : "",
  };
}

/** 判分一道客观题；没有标准答案或主观题返回 null。 */
export function gradeObjective(
  question: Question,
  answer: AnswerValue | undefined,
): QuestionGrade | null {
  if (!isObjective(question.type)) return null;
  const value: AnswerValue = answer ?? { kind: "unanswered" };

  if (question.type === "single_choice" || question.type === "multiple_choice") {
    const expected = question.reference.choiceIds.map((id) => id.trim().toUpperCase());
    if (expected.length === 0) return null;
    const actual = value.kind === "choices" ? value.values.map((id) => id.trim().toUpperCase()) : [];
    const unique = Array.from(new Set(actual));
    const matched =
      actual.length === expected.length &&
      actual.every((id) => expected.includes(id)) &&
      expected.every((id) => unique.includes(id));
    return makeGrade(
      question,
      matched ? question.score : 0,
      matched,
      matched
        ? "回答正确"
        : `回答错误，正确答案：${expected.join("、")}，你的答案：${actual.join("、") || "未作答"}`,
      expectedLabel(question),
    );
  }

  if (question.type === "true_false") {
    if (question.reference.judge === null) return null;
    const expected = question.reference.judge;
    const actual = value.kind === "judge" ? value.value : null;
    const matched = actual !== null && actual === expected;
    return makeGrade(
      question,
      matched ? question.score : 0,
      matched,
      matched
        ? "回答正确"
        : `回答错误，正确答案：${expected ? "正确" : "错误"}，你的答案：${
            actual === null ? "未作答" : actual ? "正确" : "错误"
          }`,
      expectedLabel(question),
    );
  }

  // fill_blank
  const referenceLines = question.reference.text.split(/\r?\n/);
  while (referenceLines.length > 0 && referenceLines[referenceLines.length - 1].trim() === "") {
    referenceLines.pop();
  }
  if (referenceLines.length === 0) return null;
  const userLines = value.kind === "text" ? value.text.split(/\r?\n/) : [];
  let matchedCount = 0;
  const details: string[] = [];
  referenceLines.forEach((line, index) => {
    const alternatives = line.split("||");
    const firstChoice = alternatives.map((item) => item.trim()).find((item) => item.length > 0) ?? "";
    const userLine = (userLines[index] ?? "").trim();
    const normalizedUser = normalizeText(userLine);
    const matched =
      normalizedUser.length > 0 &&
      alternatives.some((alternative) => normalizeText(alternative) === normalizedUser);
    if (matched) {
      matchedCount += 1;
      details.push(`第 ${index + 1} 空正确`);
    } else {
      details.push(`第 ${index + 1} 空错误（应填 ${firstChoice}）`);
    }
  });
  const ratio = matchedCount / referenceLines.length;
  const correct = matchedCount === referenceLines.length;
  return makeGrade(
    question,
    Math.round(question.score * ratio * 100) / 100,
    correct,
    correct ? "全部填空正确" : details.join("；"),
    expectedLabel(question),
  );
}

/** 主观题的关键词降级判分（AI 未配置时兜底，只作参考）。 */
export function heuristicGrade(question: Question, answer: AnswerValue | undefined): QuestionGrade {
  const text = answer?.kind === "text" ? answer.text : "";
  const rubric = question.reference.rubric.filter((item) => item.trim().length > 0);
  const reference = question.reference.text.trim();
  // 关键词只在**学生作答**里匹配；把参考答案算进去会把空答卷判成满分。
  const source = text.toLowerCase();
  const keywords = new Set<string>();
  for (const item of rubric) {
    for (const piece of item.split(/[，。、；;,.\s/（）()和与]+/)) {
      if (piece.length >= 2 && piece.length <= 12) keywords.add(piece.toLowerCase());
    }
  }
  const hits = Array.from(keywords).filter((keyword) => source.includes(keyword));
  const ratio =
    keywords.size === 0 ? (text.trim() ? 0.6 : 0) : Math.min(1, hits.length / Math.max(3, keywords.size));
  const score = text.trim() ? Math.round(question.score * ratio * 100) / 100 : 0;
  const hitList = hits.slice(0, 6).join("、");
  return {
    questionId: question.id,
    score,
    fullScore: question.score,
    correct: ratio >= 0.85,
    source: "ai",
    feedback: text.trim()
      ? `离线降级判分：命中评分要点 ${hits.length} 处${hitList ? `（${hitList}）` : ""}，仅供参考。`
      : "未作答，按 0 分计。",
    confidence: 0.3,
    expected: reference,
    explanation: question.reference.explanation ?? "",
    explanationSource: question.reference.explanation ? "paper" : "",
  };
}

/** 题干纯文本（AI 提示词与列表摘要用）。 */
export function questionStemText(question: Question): string {
  return richTextText(question.stem);
}

/** 填空题单个空的答案（词 + 选项字母），段落翻译填答案时用。 */
export function expectedBlankAnswer(question: Question): { word: string; letter: string } {
  if (question.type !== "fill_blank") return { word: "", letter: "" };
  const lines = question.reference.text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const alternatives = (lines[0] ?? "")
    .split("||")
    .map((item) => item.trim())
    .filter(Boolean);
  const letter = alternatives.find((item) => /^[A-Za-z]$/.test(item)) ?? "";
  const word =
    alternatives.find((item) => item.length > 1 && /^[A-Za-z][A-Za-z\-\' ]*$/.test(item)) ??
    alternatives[0] ??
    "";
  return { word, letter: letter.toUpperCase() };
}

/** 标准答案的展示文本：选词填空把「buffer||B||B)」收敛成「B（buffer）」。 */
export function expectedDisplay(question: Question): string {
  if (question.type === "fill_blank") {
    return question.reference.text
      .split(/\r?\n/)
      .filter((line) => line.trim() !== "")
      .map((line) => {
        const alternatives = line
          .split("||")
          .map((item) => item.trim())
          .filter(Boolean);
        const letter = alternatives.find((item) => /^[A-Za-z]$/.test(item));
        const word = alternatives.find(
          (item) => !/^[A-Za-z]$/.test(item) && /^[A-Za-z][A-Za-z\- ]*$/.test(item),
        );
        if (letter) return `${letter.toUpperCase()}${word ? `（${word}）` : ""}`;
        return alternatives[0] ?? "";
      })
      .join("、");
  }
  if (question.reference.choiceIds.length > 0) return question.reference.choiceIds.join("、");
  if (question.type === "true_false") {
    return question.reference.judge === null ? "" : question.reference.judge ? "正确" : "错误";
  }
  return question.reference.text;
}
