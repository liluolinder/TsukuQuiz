#!/usr/bin/env node
/** .tsq 校验：node scripts/validate-tsq.mjs <file.tsq>（复用 src/lib/tsq.ts 的解析与校验规则）。 */

import { readFileSync } from "node:fs";
import { parsePaperText } from "../src/lib/tsq.ts";

const file = process.argv[2];
if (!file) {
  console.error("用法：node scripts/validate-tsq.mjs <paper.tsq>");
  process.exit(2);
}

let text;
try {
  text = readFileSync(file, "utf8");
} catch (failure) {
  console.error(`读不到文件：${failure.message}`);
  process.exit(2);
}

const result = parsePaperText(text);
if (!result.ok) {
  console.log(`INVALID  ${file}`);
  console.log(`  ${result.error}`);
  process.exit(1);
}

const { paper, issues } = result;
const errors = issues.filter((issue) => issue.severity === "error");
const warnings = issues.filter((issue) => issue.severity === "warning");
const total = paper.questions.reduce((sum, question) => sum + question.score, 0);
const objective = paper.questions.filter((question) =>
  ["single_choice", "multiple_choice", "true_false", "fill_blank"].includes(question.type),
).length;

console.log(`${errors.length === 0 ? "VALID" : "INVALID"}  ${file}`);
console.log(`  title=${paper.meta.title}`);
console.log(
  `  questions=${paper.questions.length} total=${total} objective=${objective} subjective=${
    paper.questions.length - objective
  }`,
);
console.log(`  materials=${paper.materials.length}`);
console.log(`  issues=${issues.length}（error=${errors.length} warning=${warnings.length}）`);
for (const issue of issues.slice(0, 20)) {
  console.log(`  - [${issue.severity}] ${issue.path}：${issue.message}`);
}
process.exit(errors.length === 0 ? 0 : 1);
