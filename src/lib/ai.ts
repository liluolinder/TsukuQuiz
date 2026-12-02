/** AI 批改 / 讲解：浏览器侧提示词与调用（请求经 /api/ai 代理；密钥可托管在服务端，不再随请求发送）。 */

import type { ModelProfile, Settings } from "./storage";
import type { Attempt, Paper, Question, QuestionGrade } from "./types";
import { richTextText } from "./types";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** 纯静态部署（GitHub Pages）没有 /api 代理，AI 功能不可用。 */
export const AI_AVAILABLE = process.env.NEXT_PUBLIC_STATIC !== "1";

const STATIC_HINT =
  "在线版（GitHub Pages）是纯静态站点，没有后端代理，AI 批改 / 讲解 / 翻译不可用。\n" +
  "需要 AI 功能请在本地运行：pnpm install && pnpm dev（或 pnpm build && pnpm start）。";

export type ActiveTarget = { provider: ModelProfile; model: string };

/** 当前可用的模型服务；没配置或没启用时返回 null。 */
export function activeTarget(settings: Settings): ActiveTarget | null {
  if (!settings.aiEnabled) return null;
  const provider = settings.providers.find((item) => item.id === settings.activeProviderId);
  if (!provider) return null;
  const model = settings.activeModel || provider.models[0];
  if (!model) return null;
  if (!provider.baseUrl.trim()) return null;
  return { provider, model };
}

function requestBody(
  settings: Settings,
  target: ActiveTarget,
  messages: ChatMessage[],
  stream: boolean,
) {
  return JSON.stringify({
    protocol: target.provider.protocol,
    baseUrl: target.provider.baseUrl,
    // 密钥走服务端托管，请求体里只出现 providerId
    providerId: target.provider.id,
    model: target.model,
    temperature: settings.temperature,
    maxTokens: settings.maxTokens,
    messages,
    stream,
  });
}

/** 一次性返回（非流式）。 */
async function chatOnce(
  settings: Settings,
  target: ActiveTarget,
  messages: ChatMessage[],
): Promise<string> {
  if (!AI_AVAILABLE) throw new Error(STATIC_HINT);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(10, settings.timeoutSeconds) * 1000);
  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: requestBody(settings, target, messages, false),
    });
    const payload = (await response.json()) as { text?: string; error?: string };
    if (!response.ok || payload.error) {
      throw new Error(payload.error || `模型服务返回 ${response.status}`);
    }
    return payload.text ?? "";
  } finally {
    clearTimeout(timeout);
  }
}

/** 流式：逐段回调增量；返回完整文本。 */
async function chatStream(
  settings: Settings,
  target: ActiveTarget,
  messages: ChatMessage[],
  onDelta?: (delta: string, full: string) => void,
): Promise<string> {
  if (!AI_AVAILABLE) throw new Error(STATIC_HINT);
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.max(30, settings.timeoutSeconds) * 1000,
  );
  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: requestBody(settings, target, messages, true),
    });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({ error: `HTTP ${response.status}` }))) as {
        error?: string;
      };
      throw new Error(payload.error || `模型服务返回 ${response.status}`);
    }
    if (!contentType.includes("text/event-stream") || !response.body) {
      const text = await response.text();
      onDelta?.(text, text);
      return text;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separator = buffer.indexOf("\n\n");
      while (separator >= 0) {
        const chunk = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf("\n\n");
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === "[DONE]") continue;
          let parsed: { delta?: string; error?: string };
          try {
            parsed = JSON.parse(raw) as { delta?: string; error?: string };
          } catch {
            continue;
          }
          if (parsed.error) throw new Error(parsed.error);
          if (parsed.delta) {
            full += parsed.delta;
            onDelta?.(parsed.delta, full);
          }
        }
      }
    }
    return full;
  } finally {
    clearTimeout(timeout);
  }
}

/** 从模型输出里取第一个 JSON 对象（容忍 ```json 围栏与前后废话）。 */
function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型没有返回 JSON");
  return JSON.parse(cleaned.slice(start, end + 1));
}

function stemOf(question: Question, limit = 1600): string {
  return richTextText(question.stem).slice(0, limit);
}

function optionsOf(question: Question): string {
  if (question.options.length === 0) return "（本题无选项）";
  return question.options
    .map(
      (option) =>
        `${option.id}) ${option.content.blocks
          .map((block) => (block.kind === "paragraph" || block.kind === "quote" ? block.text : ""))
          .join(" ")}`,
    )
    .join("\n");
}

function answerOf(question: Question): string {
  if (question.reference.choiceIds.length > 0) return question.reference.choiceIds.join("、");
  if (question.type === "true_false") {
    return question.reference.judge === null ? "" : question.reference.judge ? "正确" : "错误";
  }
  return question.reference.text.slice(0, 1200);
}

/* ================================================================== 批改 */

function questionBrief(question: Question, answerText: string) {
  return {
    questionId: question.id,
    type: question.type,
    score: question.score,
    stem: stemOf(question, 1200),
    reference: question.reference.text.slice(0, 2000),
    rubric: question.reference.rubric,
    answer: answerText.slice(0, 4000),
  };
}

/** AI 批改主观题（简答/论述/翻译这类）。 */
export async function aiGradeSubjectives(
  settings: Settings,
  target: ActiveTarget,
  paper: Paper,
  attempt: Attempt,
): Promise<QuestionGrade[]> {
  const items = paper.questions
    .filter((question) => question.type === "short_answer" || question.type === "essay")
    .map((question) => {
      const answer = attempt.answers[question.id];
      return questionBrief(question, answer?.kind === "text" ? answer.text : "");
    });
  if (items.length === 0) return [];

  const system = [
    "你是大学英语六级（CET-6）阅卷老师，负责批改写作、翻译等主观题。",
    "评分依据是【题目要求】和【评分要点/评分标准】，不是照参考答案逐词比对：",
    "1) 参考答案只是「一种可行表达」。学生只要意思正确、切题、语法正确、达到字数或信息覆盖要求，就应得相应分数；措辞、句式、结构与范文不同不扣分。",
    "2) 只有这些情况才扣分：跑题或偏离题目要求；漏译/漏写关键信息点；语法或词汇错误影响理解；字数明显不足（如写作少于 150 词）；逐句照抄题干；中英混杂、中式英语严重。",
    "3) 评分维度：写作看内容（切题、要点、展开）· 结构（分段、连贯）· 语言（语法、词汇、句式）· 字数与格式；翻译看信息完整（无漏译/误译）· 表达通顺（无中式英语、无语法错误）· 用词准确。",
    "4) 先按维度分别判断，再合成一个分数（可精确到 0.5，不超过满分）；反馈里明确说明扣分属于「内容 / 结构 / 语言 / 字数」哪一类，引用学生原句说明问题，最后给 1–2 条可执行改进建议。不要罗列「范文有而学生没有」的表达。",
    '只输出严格 JSON：{"grades":[{"questionId":"字符串","score":数字,"correct":布尔,"feedback":"字符串"}]}，不要输出其它内容。',
  ].join("\n");
  const user =
    `请按题目要求与评分标准批改下面 ${items.length} 道主观题（参考答案仅供参考，不作为唯一标准）：\n` +
    JSON.stringify(items, null, 2);
  const text = await chatOnce(settings, target, [
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
  const parsed = extractJson(text) as { grades?: unknown[] };
  const byId = new Map<string, { score: number; correct: boolean; feedback: string }>();
  for (const raw of parsed.grades ?? []) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    const id = String(record.questionId ?? "");
    if (!id) continue;
    const score = Number(record.score);
    byId.set(id, {
      score: Number.isFinite(score) ? score : 0,
      correct: record.correct === true,
      feedback: String(record.feedback ?? "").trim(),
    });
  }

  return items
    .map((item) => {
      const question = paper.questions.find((candidate) => candidate.id === item.questionId);
      if (!question) return null;
      const graded = byId.get(question.id);
      if (!graded) return null;
      const score = Math.max(0, Math.min(question.score, graded.score));
      const grade: QuestionGrade = {
        questionId: question.id,
        score,
        fullScore: question.score,
        correct: graded.correct || score >= question.score * 0.85,
        source: "ai",
        feedback: graded.feedback || "AI 批改完成",
        confidence: 0.8,
        expected: question.reference.text,
        explanation: question.reference.explanation ?? "",
        explanationSource: question.reference.explanation ? "paper" : "",
      };
      return grade;
    })
    .filter((grade): grade is QuestionGrade => grade !== null);
}

/* ================================================================== 讲解 */

/** 单题讲解的提示词：解题思路 + 选项翻译，越详细越好。 */
function questionTeachMessages(question: Question): ChatMessage[] {
  const system =
    "你是大学英语六级/考研英语的讲题老师。请针对这道题写一份「解题教学」，目标是教会学生下次怎么自己得出答案，越详细越好。" +
    "按下面结构分点写（用 1) 2) 3) 小标题，纯文本，不要 Markdown 表格）：\n" +
    "1) 题干翻译与关键信息：逐句中文翻译题干，标出题眼（问的是什么）。\n" +
    "2) 选项翻译与逐项判断：把每个选项翻译成中文，然后逐个说明「对在哪 / 错在哪（偷换、无中生有、范围扩大、张冠李戴等）」。\n" +
    "3) 解题步骤：从题干关键词 → 回原文哪一段哪一句（引用英文原句 + 中文翻译）→ 同义替换 → 得出答案，一步步写清楚。\n" +
    "4) 生词与搭配 / 易错点：列出关键生词、固定搭配，以及这题最容易踩的坑。\n" +
    "中文 450–700 字。不要只说结论，要写推理过程。";
  const user =
    `题型：${question.type}，分值：${question.score}\n` +
    `题干：${stemOf(question)}\n` +
    `选项：\n${optionsOf(question)}\n` +
    `标准答案：${answerOf(question)}\n` +
    (question.reference.explanation ? `参考解析：${question.reference.explanation}\n` : "");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** 模型偶尔会把讲解包在 JSON 里，尽量把正文取出来。 */
function unwrapText(raw: string): string {
  const text = raw.trim();
  if (!text.startsWith("{")) return text;
  try {
    const parsed = extractJson(text) as Record<string, unknown>;
    for (const key of ["explanation", "text", "content", "overview"] as const) {
      const value = parsed[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    const explanations = parsed.explanations;
    if (Array.isArray(explanations) && explanations.length > 0) {
      const first = explanations[0];
      if (first && typeof first === "object") {
        const value = (first as Record<string, unknown>).explanation;
        if (typeof value === "string" && value.trim()) return value.trim();
      }
    }
  } catch {
    // 不是 JSON，按纯文本返回
  }
  return text;
}

/** 单题讲解（流式，用于「让 AI 写讲解」按钮）。 */
export async function aiExplainQuestion(
  settings: Settings,
  target: ActiveTarget,
  question: Question,
): Promise<string> {
  const raw = await chatStream(settings, target, questionTeachMessages(question));
  const text = unwrapText(raw);
  if (!text.trim()) throw new Error("模型没有返回讲解");
  return text.trim();
}

/** 本大题总纲的提示词：考什么 + 通用步骤 + 逐题一句怎么入手。 */
function sectionOverviewMessages(
  sectionTitle: string,
  questions: Question[],
  scores: { score: number; full: number; correct: boolean }[],
): ChatMessage[] {
  const rows = questions.map((question, index) => ({
    no: index + 1,
    type: question.type,
    score: question.score,
    got: Math.round((scores[index]?.score ?? 0) * 10) / 10,
    stem: stemOf(question, 160),
  }));
  const total = questions.reduce((sum, question) => sum + question.score, 0);
  const got = rows.reduce((sum, row) => sum + (row.got ?? 0), 0);
  const system =
    "你是大学英语六级/考研英语的讲题老师。请为这一大题写「本大题解题总纲」，目标是让学生掌握这一类题的通用解法，越详细越好。" +
    "按下面结构分点写（纯文本，用 1) 2) 3) 小标题）：\n" +
    "1) 这一大题考什么：能力点、命题规律、评分/判分方式。\n" +
    "2) 通用解题步骤：按顺序列出可操作的步骤（读题干关键词 → 定位原文哪类信息 → 比对选项 → 排除干扰项），并说明每步要看什么。\n" +
    "3) 本大题逐题入手：每题一句话「这题从哪里下手、答案依据在哪」。\n" +
    "4) 本次失分诊断与改进：结合得分说明薄弱点，给 2–3 条可执行训练建议。\n" +
    "中文 500–800 字，写具体方法，不要空话。";
  const user =
    `大题：${sectionTitle}\n本大题总分 ${total}，本次得分 ${Math.round(got * 10) / 10}。\n` +
    `题目：\n${JSON.stringify(rows, null, 2)}`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/**
 * 本大题解析：先流式写总纲，再逐题流式讲解。
 * 回调让结果页实时显示（总纲写在大题头部、每题讲解写在对应题目里）。
 */
export async function aiAnalyzeSection(
  settings: Settings,
  target: ActiveTarget,
  sectionTitle: string,
  questions: Question[],
  scores: { score: number; full: number; correct: boolean }[],
  handlers: {
    onProgress?: (message: string) => void;
    onOverviewDelta?: (delta: string, full: string) => void;
    onQuestionDelta?: (questionId: string, delta: string, full: string) => void;
  } = {},
): Promise<{ overview: string; notes: Record<string, string> }> {
  handlers.onProgress?.("AI 正在写本大题解题总纲…");
  const overview = await chatStream(
    settings,
    target,
    sectionOverviewMessages(sectionTitle, questions, scores),
    (delta, full) => handlers.onOverviewDelta?.(delta, full),
  );
  const notes: Record<string, string> = {};
  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[index];
    handlers.onProgress?.(`正在逐题讲解 ${index + 1} / ${questions.length} 题…`);
    const text = await chatStream(settings, target, questionTeachMessages(question), (delta, full) =>
      handlers.onQuestionDelta?.(question.id, delta, full),
    );
    const trimmed = text.trim();
    if (trimmed) notes[question.id] = trimmed;
  }
  return { overview: overview.trim(), notes };
}

export type ParagraphBlank = { no: string; word: string; letter: string };

/** 阅读材料某一段的翻译（流式）；有空格时按答案把词填进译文。 */
export async function translateParagraph(
  settings: Settings,
  target: ActiveTarget,
  text: string,
  blanks: ParagraphBlank[] = [],
  onDelta?: (delta: string, full: string) => void,
): Promise<string> {
  const withBlanks = blanks.filter((blank) => blank.word);
  const system = withBlanks.length
    ? "你是英语翻译老师。把下面这段英文翻译成准确、通顺的现代汉语：忠实原意、保留逻辑与语气，长句按中文习惯拆分。" +
      "原文里的 __26__ 这类是题目挖的空：请把给定的答案词译成恰当的中文后直接写进译文，句子要读起来自然连贯。" +
      "例如 __26__ = buffer（B）时，译文应写成「你偏好多大的缓冲区域」，不要保留 __26__，不要出现选项字母或英文原词，不要加括号或脚注。"
    : "你是英语翻译老师。把下面这段英文翻译成准确、通顺的现代汉语：忠实原意、保留逻辑与语气，" +
      "长句按中文习惯拆分，人名地名用通用译名。只输出译文本身，不要英文原文、不要解释、不要加标题。";
  const user = withBlanks.length
    ? `原文：\n${text}\n\n空格答案：\n${withBlanks
        .map((blank) => `__${blank.no}__ = ${blank.word}${blank.letter ? `（${blank.letter}）` : ""}`)
        .join("\n")}`
    : text;
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const raw = await chatStream(settings, target, messages, onDelta);
  const trimmed = unwrapText(raw).trim();
  if (!trimmed) throw new Error("模型没有返回译文");
  return trimmed;
}

/** 联通性测试：发一句最短的请求。 */
export async function testConnection(
  settings: Settings,
  target: ActiveTarget,
): Promise<string> {
  const text = await chatOnce(settings, target, [
    { role: "user", content: "只回复两个字：可用" },
  ]);
  return text.trim() || "(空响应)";
}
