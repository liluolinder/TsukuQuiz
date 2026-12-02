/** .tsq 试卷解析 / 校验 / 序列化（与 TsukuQuizFormat 的 tsukuquiz.paper v1 对齐）。 */

import type {
  Block,
  ChoiceOption,
  Material,
  OutlineNode,
  Paper,
  Question,
  QuestionType,
  ReferenceAnswer,
  RichText,
  ValidationIssue,
} from "./types";

type Raw = Record<string, unknown>;

const QUESTION_TYPES: QuestionType[] = [
  "single_choice",
  "multiple_choice",
  "true_false",
  "fill_blank",
  "short_answer",
  "essay",
];

function asRecord(value: unknown): Raw | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Raw)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function strArray(value: unknown): string[] {
  return asArray(value)
    .map((item) => str(item).trim())
    .filter((item) => item.length > 0);
}

function boolOrNull(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (text === "true" || text === "t" || text === "对" || text === "正确") return true;
    if (text === "false" || text === "f" || text === "错" || text === "错误") return false;
  }
  return null;
}

function parseBlock(value: unknown): Block | null {
  const record = asRecord(value);
  if (!record) return null;
  const kind = str(record.kind, "paragraph").toLowerCase();
  switch (kind) {
    case "paragraph":
      return { kind: "paragraph", text: str(record.text) };
    case "quote":
      return { kind: "quote", text: str(record.text) };
    case "code":
    case "codeblock":
      return {
        kind: "code",
        language: str(record.language ?? record.info) || undefined,
        code: str(record.code ?? record.text),
      };
    case "image":
      return { kind: "image", uri: str(record.uri), caption: str(record.caption) || undefined };
    case "audio":
      return { kind: "audio", uri: str(record.uri), caption: str(record.caption) || undefined };
    default:
      return { kind: "paragraph", text: str(record.text) };
  }
}

/** 内容（RichText）：支持 {blocks:[...]}、数组或裸字符串。 */
export function parseRichText(value: unknown): RichText {
  if (typeof value === "string") {
    const blocks = value
      .replace(/\r\n/g, "\n")
      .split("\n\n")
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map<Block>((text) => ({ kind: "paragraph", text }));
    return { blocks };
  }
  if (Array.isArray(value)) {
    return { blocks: value.map(parseBlock).filter((block): block is Block => block !== null) };
  }
  const record = asRecord(value);
  if (!record) return { blocks: [] };
  const raw = record.blocks ?? record.content;
  if (typeof raw === "string") return parseRichText(raw);
  if (Array.isArray(raw)) {
    return { blocks: raw.map(parseBlock).filter((block): block is Block => block !== null) };
  }
  return { blocks: [] };
}

function parseOutline(value: unknown): OutlineNode {
  const record = asRecord(value);
  if (!record) return { id: "root", title: "试卷大纲", children: [] };
  return {
    id: str(record.id, "root") || "root",
    title: str(record.title, "试卷大纲"),
    children: asArray(record.children).map(parseOutline),
  };
}

function parseQuestionType(value: unknown): QuestionType {
  const text = str(value).trim() as QuestionType;
  return QUESTION_TYPES.includes(text) ? text : "short_answer";
}

function parseReference(value: unknown, type: QuestionType): ReferenceAnswer {
  const record = asRecord(value) ?? {};
  const choiceIds = strArray(record.choiceIds ?? record.answers ?? record.choice_ids);
  return {
    choiceIds,
    judge: boolOrNull(record.judge ?? (type === "true_false" ? record.answer : undefined)),
    text: str(record.text ?? (typeof record.answer === "string" ? record.answer : "")),
    rubric: strArray(record.rubric),
    explanation: str(record.explanation),
  };
}

function parseOptions(value: unknown): ChoiceOption[] {
  return asArray(value)
    .map((item, index) => {
      const record = asRecord(item);
      if (!record) return null;
      const id = str(record.id, String.fromCharCode(65 + index)) || String.fromCharCode(65 + index);
      return { id, content: parseRichText(record.content ?? record.text) } satisfies ChoiceOption;
    })
    .filter((option): option is ChoiceOption => option !== null);
}

function parseBlanks(value: unknown, count: number): { id: string; label: string }[] {
  const blanks = asArray(value)
    .map((item) => {
      const record = asRecord(item);
      if (!record) return null;
      return { id: str(record.id), label: str(record.label) };
    })
    .filter((blank): blank is { id: string; label: string } => blank !== null);
  if (blanks.length > 0) return blanks;
  return Array.from({ length: Math.max(count, 1) }, (_, index) => ({
    id: String(index + 1),
    label: `第 ${index + 1} 空`,
  }));
}

function parseQuestion(value: unknown, index: number): Question | null {
  const record = asRecord(value);
  if (!record) return null;
  const type = parseQuestionType(record.type);
  const reference = parseReference(record.reference, type);
  const blankCount = Math.max(
    reference.text ? reference.text.split("\n").length : 0,
    asArray(record.blanks).length,
  );
  return {
    id: str(record.id, `q${index + 1}`) || `q${index + 1}`,
    type,
    stem: parseRichText(record.stem),
    materialId: str(record.materialId),
    options: parseOptions(record.options),
    blanks: type === "fill_blank" ? parseBlanks(record.blanks, blankCount) : [],
    reference,
    outlineId: str(record.outlineId, "root") || "root",
    tags: strArray(record.tags),
    difficulty:
      str(record.difficulty).toLowerCase() === "easy"
        ? "easy"
        : str(record.difficulty).toLowerCase() === "hard"
          ? "hard"
          : "medium",
    score: num(record.score ?? record.points, 5),
    source: str(record.source),
  };
}

function parseMaterial(value: unknown, index: number): Material | null {
  const record = asRecord(value);
  if (!record) return null;
  return {
    id: str(record.id, `m${index + 1}`) || `m${index + 1}`,
    title: str(record.title),
    content: parseRichText(record.content),
  };
}

export type ParseResult =
  | { ok: true; paper: Paper; issues: ValidationIssue[] }
  | { ok: false; error: string; issues: ValidationIssue[] };

/** 解析 .tsq 文本；结构不对时返回可读错误。 */
export function parsePaperText(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (failure) {
    return {
      ok: false,
      error: `不是合法 JSON：${failure instanceof Error ? failure.message : String(failure)}`,
      issues: [],
    };
  }
  const record = asRecord(raw);
  if (!record) return { ok: false, error: "试卷根节点必须是对象", issues: [] };
  if (str(record.format) !== "tsukuquiz.paper") {
    return {
      ok: false,
      error: `format 不是 tsukuquiz.paper（实际：${str(record.format) || "空"}）`,
      issues: [],
    };
  }
  if (num(record.version, 0) !== 1) {
    return {
      ok: false,
      error: `version 不受支持（实际：${str(record.version) || "空"}）`,
      issues: [],
    };
  }
  const metaRecord = asRecord(record.meta) ?? {};
  const questions = asArray(record.questions)
    .map(parseQuestion)
    .filter((question): question is Question => question !== null);
  const paper: Paper = {
    format: "tsukuquiz.paper",
    version: 1,
    meta: {
      id: str(metaRecord.id) || `paper-${Date.now()}`,
      title: str(metaRecord.title),
      subject: str(metaRecord.subject),
      description: str(metaRecord.description),
      author: str(metaRecord.author),
      createdAt: num(metaRecord.createdAt, Date.now()),
      updatedAt: num(metaRecord.updatedAt, Date.now()),
      tags: strArray(metaRecord.tags),
    },
    outline: parseOutline(record.outline),
    materials: asArray(record.materials)
      .map(parseMaterial)
      .filter((material): material is Material => material !== null),
    questions,
  };
  const issues = validatePaper(paper);
  return { ok: true, paper, issues };
}

/** 结构校验：与 TsukuQuizFormat.validatePaper 同规则（error 阻断，warning 提示）。 */
export function validatePaper(paper: Paper): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!paper.meta.title.trim()) {
    issues.push({ path: "meta.title", message: "试卷标题不能为空", severity: "error" });
  }
  if (paper.questions.length === 0) {
    issues.push({ path: "questions", message: "试卷没有任何题目", severity: "error" });
  }
  const materialIds = new Set(paper.materials.map((material) => material.id));
  const outlineIds = collectOutlineIds(paper.outline);
  const seenQuestions = new Set<string>();
  paper.questions.forEach((question, index) => {
    const base = `questions[${index}]`;
    if (!question.id.trim()) {
      issues.push({ path: `${base}.id`, message: "题目 id 不能为空", severity: "error" });
    }
    if (seenQuestions.has(question.id)) {
      issues.push({ path: `${base}.id`, message: `题目 id 重复：${question.id}`, severity: "error" });
    }
    seenQuestions.add(question.id);
    if (!(question.score > 0)) {
      issues.push({ path: `${base}.score`, message: "题目分值必须大于 0", severity: "error" });
    }
    if (question.stem.blocks.length === 0) {
      issues.push({ path: `${base}.stem`, message: "题干不能为空", severity: "warning" });
    }
    if (question.type === "single_choice" || question.type === "multiple_choice") {
      if (question.options.length < 2) {
        issues.push({ path: `${base}.options`, message: "选择题至少要有 2 个选项", severity: "error" });
      }
      const optionIds = new Set<string>();
      question.options.forEach((option, optionIndex) => {
        if (!option.id.trim()) {
          issues.push({
            path: `${base}.options[${optionIndex}].id`,
            message: "选项 id 不能为空",
            severity: "error",
          });
        }
        if (optionIds.has(option.id)) {
          issues.push({
            path: `${base}.options[${optionIndex}].id`,
            message: `选项 id 重复：${option.id}`,
            severity: "error",
          });
        }
        optionIds.add(option.id);
        if (option.content.blocks.length === 0) {
          issues.push({
            path: `${base}.options[${optionIndex}].content`,
            message: "选项内容不能为空",
            severity: "warning",
          });
        }
      });
      if (question.reference.choiceIds.length === 0) {
        issues.push({
          path: `${base}.reference`,
          message: "选择题缺少标准答案，交卷后只能交给 AI 判分",
          severity: "warning",
        });
      }
      for (const choiceId of question.reference.choiceIds) {
        if (!optionIds.has(choiceId)) {
          issues.push({
            path: `${base}.reference.choiceIds`,
            message: `标准答案 ${choiceId} 不在选项里`,
            severity: "error",
          });
        }
      }
    }
    if (question.type === "true_false" && question.reference.judge === null) {
      issues.push({
        path: `${base}.reference`,
        message: "判断题缺少标准答案，交卷后只能交给 AI 判分",
        severity: "warning",
      });
    }
    if (question.type === "fill_blank" && !question.reference.text.trim()) {
      issues.push({
        path: `${base}.reference`,
        message: "填空题缺少标准答案，交卷后只能交给 AI 判分",
        severity: "warning",
      });
    }
    if (question.materialId && !materialIds.has(question.materialId)) {
      issues.push({
        path: `${base}.materialId`,
        message: `引用了不存在的材料：${question.materialId}`,
        severity: "error",
      });
    }
    if (question.outlineId && !outlineIds.has(question.outlineId)) {
      issues.push({
        path: `${base}.outlineId`,
        message: `引用了不存在的大纲节点：${question.outlineId}`,
        severity: "warning",
      });
    }
  });
  return issues;
}

function collectOutlineIds(node: OutlineNode, into = new Set<string>()): Set<string> {
  into.add(node.id);
  node.children.forEach((child) => collectOutlineIds(child, into));
  return into;
}

/** 序列化成 .tsq（键序稳定、2 空格缩进、无 BOM）。 */
export function serializePaper(paper: Paper): string {
  const ordered = {
    format: paper.format,
    version: paper.version,
    meta: {
      id: paper.meta.id,
      title: paper.meta.title,
      subject: paper.meta.subject,
      description: paper.meta.description,
      author: paper.meta.author,
      createdAt: paper.meta.createdAt,
      updatedAt: paper.meta.updatedAt,
      tags: paper.meta.tags,
    },
    outline: paper.outline,
    materials: paper.materials,
    questions: paper.questions,
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** 按大纲把题目分组（保持大纲顺序，标题用于结果页/导航）。 */
export function groupQuestionsByOutline(paper: Paper): {
  id: string;
  title: string;
  items: { index: number; question: Question }[];
}[] {
  const titles = new Map<string, string>();
  const order: string[] = [];
  const walk = (node: OutlineNode) => {
    titles.set(node.id, node.title);
    order.push(node.id);
    node.children.forEach(walk);
  };
  walk(paper.outline);
  const buckets = new Map<string, { index: number; question: Question }[]>();
  paper.questions.forEach((question, index) => {
    const key = titles.has(question.outlineId) ? question.outlineId : "root";
    const list = buckets.get(key) ?? [];
    list.push({ index, question });
    buckets.set(key, list);
  });
  const ids = Array.from(new Set([...order, ...buckets.keys()])).filter(
    (id) => (buckets.get(id)?.length ?? 0) > 0,
  );
  return ids.map((id) => ({
    id,
    title: titles.get(id) ?? "未分类",
    items: buckets.get(id) ?? [],
  }));
}

/** 试卷总分。 */
export function totalScore(paper: Paper): number {
  return paper.questions.reduce((sum, question) => sum + question.score, 0);
}

/** 题目所属大纲路径（用于详情页概览）。 */
export function outlinePaths(paper: Paper): { node: OutlineNode; depth: number; count: number }[] {
  const counts = new Map<string, number>();
  for (const question of paper.questions) {
    counts.set(question.outlineId, (counts.get(question.outlineId) ?? 0) + 1);
  }
  const rows: { node: OutlineNode; depth: number; count: number }[] = [];
  const walk = (node: OutlineNode, depth: number) => {
    const own = counts.get(node.id) ?? 0;
    const childSum = node.children.reduce((sum, child) => sum + countIn(child, counts), 0);
    rows.push({ node, depth, count: own + (depth === 0 ? 0 : childSum) });
    node.children.forEach((child) => walk(child, depth + 1));
  };
  walk(paper.outline, 0);
  return rows;
}

function countIn(node: OutlineNode, counts: Map<string, number>): number {
  let total = counts.get(node.id) ?? 0;
  for (const child of node.children) total += countIn(child, counts);
  return total;
}
