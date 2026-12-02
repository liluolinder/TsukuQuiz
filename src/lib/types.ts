/** TsukuQuiz Web · 试卷与作答数据模型（对齐 .tsq 格式 v1）。 */

export type BlockKind = "paragraph" | "quote" | "code" | "image" | "audio";

export type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "quote"; text: string }
  | { kind: "code"; language?: string; code: string }
  | { kind: "image"; uri: string; caption?: string }
  | { kind: "audio"; uri: string; caption?: string };

export type RichText = { blocks: Block[] };

export type OutlineNode = { id: string; title: string; children: OutlineNode[] };

export type ChoiceOption = { id: string; content: RichText };

export type BlankSpec = { id: string; label: string };

export type QuestionType =
  | "single_choice"
  | "multiple_choice"
  | "true_false"
  | "fill_blank"
  | "short_answer"
  | "essay";

export type Difficulty = "easy" | "medium" | "hard";

export type ReferenceAnswer = {
  choiceIds: string[];
  judge: boolean | null;
  text: string;
  rubric: string[];
  explanation: string;
};

export type Question = {
  id: string;
  type: QuestionType;
  stem: RichText;
  materialId: string;
  options: ChoiceOption[];
  blanks: BlankSpec[];
  reference: ReferenceAnswer;
  outlineId: string;
  tags: string[];
  difficulty: Difficulty;
  score: number;
  source: string;
};

export type Material = { id: string; title: string; content: RichText };

export type PaperMeta = {
  id: string;
  title: string;
  subject: string;
  description: string;
  author: string;
  createdAt: number;
  updatedAt: number;
  tags: string[];
};

export type Paper = {
  format: "tsukuquiz.paper";
  version: 1;
  meta: PaperMeta;
  outline: OutlineNode;
  materials: Material[];
  questions: Question[];
};

export type AnswerValue =
  | { kind: "unanswered" }
  | { kind: "choices"; values: string[] }
  | { kind: "judge"; value: boolean }
  | { kind: "text"; text: string };

export type GradeSource = "auto" | "ai" | "manual";

export type QuestionGrade = {
  questionId: string;
  score: number;
  fullScore: number;
  correct: boolean;
  source: GradeSource;
  feedback: string;
  confidence: number;
  expected: string;
  explanation: string;
  explanationSource: "paper" | "ai" | "";
  /** AI 总解析给出的本题分析（与试卷自带解析并存）。 */
  aiNote?: string;
};

/** 高亮颜色（对应四种底色）。 */
export type AnnotationColor = "accent" | "warning" | "info" | "danger";

/** 材料上的高亮 / 批注（按字符区间存，重新排版也不会错位）。 */
export type TextAnnotation = {
  id: string;
  /** 内容作用域：材料 id */
  scope: string;
  /** 内容块下标（material.content.blocks[index]） */
  blockIndex: number;
  start: number;
  end: number;
  text: string;
  note?: string;
  color?: AnnotationColor;
  createdAt: number;
};

export type AttemptStatus = "in_progress" | "submitted" | "graded";

export type Attempt = {
  id: string;
  paperId: string;
  startedAt: number;
  submittedAt: number;
  status: AttemptStatus;
  currentIndex: number;
  elapsedMs: number;
  answers: Record<string, AnswerValue>;
  flagged: string[];
  grades: Record<string, QuestionGrade>;
  /** 各大题的 AI 分析（key = 大纲节点 id）。 */
  sectionOverviews?: Record<string, string>;
  /** 阅读材料段落译文（key = `${materialId}:${blockIndex}`）。 */
  paragraphTranslations?: Record<string, string>;
  /** 答题时在材料上做的高亮 / 批注。 */
  annotations?: TextAnnotation[];
};

export type ValidationIssue = {
  path: string;
  message: string;
  severity: "error" | "warning";
};

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  true_false: "判断题",
  fill_blank: "填空题",
  short_answer: "简答题",
  essay: "论述题",
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: "简单",
  medium: "中等",
  hard: "困难",
};

/** 选择题类（有选项作答）。 */
export function isChoiceType(type: QuestionType): boolean {
  return type === "single_choice" || type === "multiple_choice";
}

export function isObjective(type: QuestionType): boolean {
  return isChoiceType(type) || type === "true_false" || type === "fill_blank";
}

export const UNANSWERED: AnswerValue = { kind: "unanswered" };

export function answerIsEmpty(answer: AnswerValue | undefined): boolean {
  if (!answer) return true;
  switch (answer.kind) {
    case "unanswered":
      return true;
    case "choices":
      return answer.values.length === 0;
    case "judge":
      return false;
    case "text":
      return answer.text.trim().length === 0;
  }
}

/** 作答的展示文本。 */
export function answerDisplay(answer: AnswerValue | undefined): string {
  if (!answer) return "未作答";
  switch (answer.kind) {
    case "unanswered":
      return "未作答";
    case "choices":
      return answer.values.length ? answer.values.join("、") : "未作答";
    case "judge":
      return answer.value ? "正确" : "错误";
    case "text":
      return answer.text.trim() ? answer.text : "未作答";
  }
}

/** 内容块纯文本。 */
export function blockText(block: Block): string {
  switch (block.kind) {
    case "paragraph":
    case "quote":
      return block.text;
    case "code":
      return block.code;
    case "image":
      return block.caption ? `[图片：${block.caption}] ${block.uri}` : `[图片] ${block.uri}`;
    case "audio":
      return block.caption ? `[音频：${block.caption}] ${block.uri}` : `[音频] ${block.uri}`;
  }
}

export function richTextText(content: RichText | undefined): string {
  if (!content) return "";
  return content.blocks.map(blockText).join("\n");
}
