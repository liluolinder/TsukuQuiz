/** AI 批改 / 解析：浏览器侧提示词与调用（请求经 /api/ai 代理，避开 CORS 并把密钥留在本地）。 */

import type { ModelProfile, Settings } from "./storage";
import type { Attempt, Paper, Question, QuestionGrade } from "./types";
import { richTextText } from "./types";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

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

async function chat(settings: Settings, target: ActiveTarget, messages: ChatMessage[]): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(10, settings.timeoutSeconds) * 1000);
  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        protocol: target.provider.protocol,
        baseUrl: target.provider.baseUrl,
        apiKey: target.provider.apiKey,
        model: target.model,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        messages,
      }),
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

/** 从模型输出里取第一个 JSON 对象（容忍 ```json 围栏与前后废话）。 */
function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型没有返回 JSON");
  return JSON.parse(cleaned.slice(start, end + 1));
}

function questionBrief(question: Question, answerText: string) {
  return {
    questionId: question.id,
    type: question.type,
    score: question.score,
    stem: richTextText(question.stem).slice(0, 1200),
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

  const system =
    "你是严格的大学英语六级/考研级阅卷老师。按每题给出的参考答案与评分要点给学生作答打分，" +
    "分数精确到 0.5，不得超过满分；反馈用中文，指出扣分点和可改进处。" +
    '只输出严格 JSON：{"grades":[{"questionId":"字符串","score":数字,"correct":布尔,"feedback":"字符串"}]}，不要输出其它内容。';
  const user = `请批改下面 ${items.length} 道主观题：\n${JSON.stringify(items, null, 2)}`;
  const text = await chat(settings, target, [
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

/** 让 AI 给缺少解析的客观题写解析。 */
export async function aiExplain(
  settings: Settings,
  target: ActiveTarget,
  questions: Question[],
): Promise<Record<string, string>> {
  if (questions.length === 0) return {};
  const items = questions.map((question) => ({
    questionId: question.id,
    type: question.type,
    stem: richTextText(question.stem).slice(0, 1200),
    options: question.options.map((option) => ({
      id: option.id,
      text: richTextText(option.content).slice(0, 300),
    })),
    answer: question.reference.choiceIds.length
      ? question.reference.choiceIds.join("、")
      : question.type === "true_false"
        ? question.reference.judge
          ? "正确"
          : "错误"
        : question.reference.text,
  }));
  const system =
    "你是大学英语六级/考研英语的讲题老师。为每道题写 2–4 句中文解析：先给定位依据，再说明正确项为什么对、干扰项错在哪。" +
    '只输出严格 JSON：{"explanations":[{"questionId":"字符串","explanation":"字符串"}]}，不要输出其它内容。';
  const user = `请为下面 ${items.length} 道题写解析：\n${JSON.stringify(items, null, 2)}`;
  const text = await chat(settings, target, [
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
  const parsed = extractJson(text) as { explanations?: unknown[] };
  const result: Record<string, string> = {};
  for (const raw of parsed.explanations ?? []) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    const id = String(record.questionId ?? "");
    const explanation = String(record.explanation ?? "").trim();
    if (id && explanation) result[id] = explanation;
  }
  return result;
}

/** 某一大题的总评：这一大题的得分情况、失分点与针对性建议。 */
export async function aiSectionOverview(
  settings: Settings,
  target: ActiveTarget,
  sectionTitle: string,
  questions: Question[],
  scores: { score: number; full: number; correct: boolean }[],
): Promise<string> {
  const rows = questions.map((question, index) => ({
    no: index + 1,
    type: question.type,
    score: question.score,
    got: Math.round((scores[index]?.score ?? 0) * 10) / 10,
    correct: scores[index]?.correct ?? false,
    stem: richTextText(question.stem).slice(0, 100),
  }));
  const total = questions.reduce((sum, question) => sum + question.score, 0);
  const got = rows.reduce((sum, row) => sum + row.got, 0);
  const system =
    "你是大学英语六级阅卷老师。针对下面这一大题写本大题分析：先给整体得分情况，再点出这一大题考什么能力、这几次失分的原因，最后给 2–3 条可执行的改进建议。" +
    "中文，不超过 260 字，不要复述每道题。" +
    '只输出严格 JSON：{"overview":"字符串"}，不要输出其它内容。';
  const user = `大题：${sectionTitle}\n本大题总分 ${total}，得分 ${Math.round(got * 10) / 10}。\n题目表现：\n${JSON.stringify(rows)}`;
  const text = await chat(settings, target, [
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
  const parsed = extractJson(text) as { overview?: unknown };
  const overview = String(parsed.overview ?? "").trim();
  if (!overview) throw new Error("模型没有返回本大题分析");
  return overview;
}

/** 本大题解析：大题总评 + 这一大题每道题的 AI 分析（分批请求）。 */
export async function aiAnalyzeSection(
  settings: Settings,
  target: ActiveTarget,
  sectionTitle: string,
  questions: Question[],
  scores: { score: number; full: number; correct: boolean }[],
  onProgress?: (message: string) => void,
): Promise<{ overview: string; notes: Record<string, string> }> {
  onProgress?.("AI 正在分析本大题…");
  const overview = await aiSectionOverview(settings, target, sectionTitle, questions, scores);
  const notes: Record<string, string> = {};
  const batchSize = 8;
  for (let start = 0; start < questions.length; start += batchSize) {
    const batch = questions.slice(start, start + batchSize);
    onProgress?.(`正在逐题分析 ${start + 1}–${start + batch.length} / ${questions.length} 题…`);
    const part = await aiExplain(settings, target, batch);
    Object.assign(notes, part);
  }
  return { overview, notes };
}

/** 联通性测试：发一句最短的请求。 */
export async function testConnection(
  settings: Settings,
  target: ActiveTarget,
): Promise<string> {
  const text = await chat(settings, target, [
    { role: "user", content: "只回复两个字：可用" },
  ]);
  return text.trim() || "(空响应)";
}
