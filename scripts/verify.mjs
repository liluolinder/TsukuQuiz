import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE = "http://127.0.0.1:3100";
const OUT = "C:\\Project\\Web\\TsukuQuiz\\.scratch\\shots";
const TMP = "C:\\Project\\Web\\TsukuQuiz\\.scratch\\tmp";

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

const failures = [];
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` · ${detail}` : ""}`);
  if (!ok) failures.push(label);
};

const noExplainPaper = {
  format: "tsukuquiz.paper",
  version: 1,
  meta: {
    id: "paper-no-explain",
    title: "测试卷 · 无解析",
    subject: "测试",
    description: "验证 AI 批改与 AI 补解析的最小试卷",
    author: "verify.mjs",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    tags: ["测试"],
  },
  outline: { id: "root", title: "测试", children: [] },
  materials: [],
  questions: [
    {
      id: "n1",
      type: "single_choice",
      stem: { blocks: [{ kind: "paragraph", text: "2 + 2 = ?" }] },
      materialId: "",
      options: [
        { id: "A", content: { blocks: [{ kind: "paragraph", text: "3" }] } },
        { id: "B", content: { blocks: [{ kind: "paragraph", text: "4" }] } },
      ],
      blanks: [],
      reference: { choiceIds: ["B"], judge: null, text: "", rubric: [], explanation: "" },
      outlineId: "root",
      tags: [],
      difficulty: "easy",
      score: 5,
      source: "",
    },
    {
      id: "n2",
      type: "essay",
      stem: { blocks: [{ kind: "paragraph", text: "用一句话说明测试的目的。" }] },
      materialId: "",
      options: [],
      blanks: [],
      reference: {
        choiceIds: [],
        judge: null,
        text: "参考答案：验证 AI 批改链路。",
        rubric: ["点明验证目的", "语句完整"],
        explanation: "",
      },
      outlineId: "root",
      tags: [],
      difficulty: "medium",
      score: 10,
      source: "",
    },
  ],
};
const paperPath = path.join(TMP, "no-explain.tsq");
fs.writeFileSync(paperPath, JSON.stringify(noExplainPaper, null, 2), "utf8");

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run", "--no-default-browser-check", "--disable-gpu"],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const errors = [];
// 故意探测的 4xx/5xx（缺密钥、上游 401）会让浏览器记一条网络错误，过滤掉
const IGNORED_CONSOLE = /status of (400|401|403|404|502) \(/;
page.on("console", (message) => {
  if (message.type() === "error" && !IGNORED_CONSOLE.test(message.text())) {
    errors.push(message.text());
  }
});
page.on("pageerror", (error) => errors.push(error.message));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shot = async (name) => {
  await wait(400);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log("shot:", name);
};
const clickText = async (label) => {
  const handle = await page.evaluateHandle(
    (text) =>
      Array.from(document.querySelectorAll("button")).find(
        (node) => (node.textContent ?? "").trim() === text,
      ) ?? null,
    label,
  );
  const element = handle.asElement();
  if (!element) return false;
  await element.click();
  return true;
};

// ---------- 1) 题库
await page.goto(BASE, { waitUntil: "networkidle2" });
await page.waitForFunction(() => document.body.innerText.includes("英语六级"), { timeout: 20000 });
await shot("01-library");

// ---------- 2) 配置 mock 模型服务
await page.evaluate(async () => {
  const settings = {
    aiEnabled: true,
    activeProviderId: "mock",
    activeModel: "mock-1",
    temperature: 0.2,
    maxTokens: 1024,
    timeoutSeconds: 60,
    providers: [
      {
        id: "mock",
        displayName: "Mock 模型",
        protocol: "openai",
        baseUrl: "http://127.0.0.1:3210/v1",
        apiKey: "",
        models: ["mock-1"],
      },
    ],
  };
  await new Promise((resolve, reject) => {
    const open = indexedDB.open("tsukuquiz", 1);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put({ key: "settings", value: settings });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  });
});

// ---------- 3) 材料题整组 + 词库填字母
await page.goto(`${BASE}/papers/cet6-2026-06-set3-full/quiz`, { waitUntil: "networkidle2" });
await wait(900);
const firstHeader = await page.evaluate(() => document.querySelector("header")?.innerText ?? "");
check("写作排在第一位（无数字题号）", firstHeader.includes("写作") && !firstHeader.includes("第 31 题"), firstHeader.replace(/\s+/g, " "));
await clickText("下一题");
await page.waitForSelector('button[title^="把选项"]', { timeout: 20000 });
const chipCount = await page.$$eval('button[title^="把选项"]', (nodes) => nodes.length);
check("词库渲染 15 个词条", chipCount === 15, `found=${chipCount}`);
await shot("02-quiz-group");

const chip = await page.$('button[title^="把选项 A"]');
await chip?.click();
await wait(300);
const firstInput = await page.$eval('input[placeholder^="填写选项字母"]', (node) => node.value);
check("点词条填入选项字母", firstInput === "A", `value=${firstInput}`);
await shot("03-wordbank-letter");

// 材料标注：选中 → 高亮 / 批注，并随作答记录保存
const selectRange = async (blockIndex, from, to) =>
  page.evaluate(
    ({ index, start, end }) => {
      const paragraph = document.querySelectorAll("[data-block]")[index];
      if (!paragraph) return 0;
      const nodes = [];
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        nodes.push(node);
        node = walker.nextNode();
      }
      let cursor = 0;
      let startNode = null;
      let startOffset = 0;
      let endNode = null;
      let endOffset = 0;
      for (const textNode of nodes) {
        const length = textNode.textContent?.length ?? 0;
        if (!startNode && start <= cursor + length) {
          startNode = textNode;
          startOffset = Math.max(0, start - cursor);
        }
        if (!endNode && end <= cursor + length) {
          endNode = textNode;
          endOffset = Math.max(0, end - cursor);
        }
        cursor += length;
      }
      if (!startNode || !endNode) return 0;
      const range = document.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      paragraph.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      return selection.toString().trim().length;
    },
    { index: blockIndex, start: from, end: to },
  );

const selectedLength = await selectRange(0, 0, 24);
await wait(300);
const highlightClicked = await clickText("高亮");
await wait(400);
const markCount = await page.evaluate(
  () => document.querySelectorAll("mark[data-annotation-id]").length,
);
check("选中文字后可以高亮", selectedLength > 0 && highlightClicked && markCount > 0, `marks=${markCount}`);
await shot("03b-annotation-highlight");

const noteSelected = await selectRange(0, 30, 60);
await wait(300);
await clickText("批注");
await wait(250);
const noteBox = await page.$("textarea");
await noteBox?.click();
await page.keyboard.type("mock 批注：这里是定位句");
await clickText("保存批注");
await wait(500);
const noteMarks = await page.evaluate(() => ({
  marks: document.querySelectorAll("mark[data-annotation-id]").length,
  note: document.body.innerText.includes("处标注"),
}));
check("可以给选中文字加批注", noteSelected > 0 && noteMarks.marks >= 2 && noteMarks.note, `marks=${noteMarks.marks}`);
await shot("03c-annotation-note");

const quizUrl = page.url();
await page.goto(quizUrl, { waitUntil: "networkidle2" });
await wait(1400);
const persistedMarks = await page.evaluate(
  () => document.querySelectorAll("mark[data-annotation-id]").length,
);
check("标注随作答记录保存", persistedMarks >= 2, `marks=${persistedMarks}`);

// ---------- 4) 段落匹配：网格选项 + 选 E（从第 26 题点 10 次"下一题"到第 36 题）
for (let step = 0; step < 10; step += 1) {
  await clickText("下一题");
  await wait(140);
}
await wait(500);
const headerText = await page.evaluate(() => document.querySelector("header")?.innerText ?? "");
check("切到第 36 题（段落匹配组）", headerText.includes("第 36 题"), headerText.replace(/\s+/g, " "));
const gridVisible = await page.evaluate(() =>
  Array.from(document.querySelectorAll("button")).some(
    (node) => (node.textContent ?? "").includes("E 段"),
  ),
);
check("段落匹配选项渲染（E 段，网格）", gridVisible);
const optionE = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find((node) =>
      (node.textContent ?? "").trim().endsWith("E 段"),
    ) ?? null,
);
await optionE.asElement()?.click();
await wait(250);
await shot("04-matching-grid");

// ---------- 5) 交卷 → 结果（自动判分 + mock AI 批改）
await clickText("交卷");
await wait(500);
await clickText("确定交卷");
await page.waitForFunction(() => location.pathname.endsWith("/result"), { timeout: 20000 });
await wait(1500);
await shot("05-result");

const summaryText = await page.evaluate(() => document.body.innerText);
check("段落匹配题自动判分命中 2/2", summaryText.includes("2 / 2"), "");

// 从题目导航切到指定题（结果页按答题页同构渲染，只显示当前大题）
const pickFromNavigator = async (label) => {
  const navButton = await page.evaluateHandle(
    () =>
      Array.from(document.querySelectorAll("button")).find(
        (node) => (node.textContent ?? "").trim() === "题目导航",
      ) ?? null,
  );
  await navButton.asElement()?.click();
  await wait(400);
  const chip = await page.evaluateHandle((text) => {
    const panels = Array.from(document.querySelectorAll("div.fixed"));
    const scope = panels[panels.length - 1] ?? document;
    return (
      Array.from(scope.querySelectorAll("button")).find((node) =>
        (node.textContent ?? "").trim().startsWith(text),
      ) ?? null
    );
  }, label);
  await chip.asElement()?.click();
  await wait(700);
};

await pickFromNavigator("写作");
const writingText = await page.evaluate(() => document.body.innerText);
check("AI 批改反馈写入结果页", writingText.includes("mock 批改"), "found mock feedback");
await shot("06-result-writing");

await pickFromNavigator("26");
const blankText = await page.evaluate(() => document.body.innerText);
check("标准答案收敛成 B（buffer）", blankText.includes("B（buffer）"), "");
await shot("06b-result-blank");

// 段落翻译：默认不显示，点一下展开 AI 译文，再点收起
const paragraph = await page.$("[data-paragraph]");
const beforeTranslate = await page.evaluate(
  () => (document.querySelector("[data-paragraph]")?.innerText ?? "").includes("【译】"),
);
await paragraph?.click();
await page
  .waitForFunction(
    () => (document.querySelector("[data-paragraph]")?.innerText ?? "").includes("缓冲区域"),
    { timeout: 20000 },
  )
  .catch(() => {});
const afterTranslate = await page.evaluate(
  () => (document.querySelector("[data-paragraph]")?.innerText ?? "").includes("【译】"),
);
check("段落译文展开", !beforeTranslate && afterTranslate);
const answerInTranslation = await page.evaluate(() => {
  const text = document.querySelector("[data-paragraph]")?.innerText ?? "";
  return { hasWord: text.includes("缓冲区域"), hasLetter: text.includes("（B）") };
});
check(
  "译文直接填入答案词（不带字母）",
  answerInTranslation.hasWord && !answerInTranslation.hasLetter,
);
await shot("06b2-result-translation");
await paragraph?.click();
await wait(400);
const collapsed = await page.evaluate(
  () => !(document.querySelector("[data-paragraph]")?.innerText ?? "").includes("【译】"),
);
check("段落译文收起", collapsed);

// 结果页与答题页同构：作答框 / 解析默认全部展开

// 本大题解析（大题总评 + 逐题分析）
const analyzeBtn = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find((node) =>
      (node.textContent ?? "").includes("本大题解析"),
    ) ?? null,
);
await analyzeBtn.asElement()?.click();
await page
  .waitForFunction(() => document.body.innerText.includes("mock 本大题分析"), { timeout: 30000 })
  .catch(() => {});
await new Promise((resolve) => setTimeout(resolve, 600));
const overviewSeen = await page.evaluate(() =>
  document.body.innerText.includes("mock 本大题分析"),
);
check("本大题分析写入结果页", overviewSeen);
const noteText = await page.evaluate(() => document.body.innerText);
check("本大题逐题分析写入结果页", noteText.includes("mock 解析"));
await shot("06c-result-ai-overview");

// ---------- 6) 导入无解析试卷 → AI 批改 + AI 补解析
await page.goto(BASE, { waitUntil: "networkidle2" });
const input = await page.$('input[type="file"]');
await input?.uploadFile(paperPath);
await wait(900);
const libraryText = await page.evaluate(() => document.body.innerText);
check("导入 .tsq 成功", libraryText.includes("测试卷 · 无解析"), "");
await shot("07-library-imported");

await page.goto(`${BASE}/papers/paper-no-explain/quiz`, { waitUntil: "networkidle2" });
await page.waitForSelector("textarea", { timeout: 20000 }).catch(() => {});
const optionB = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find((node) =>
      (node.textContent ?? "").trim().endsWith("4"),
    ) ?? null,
);
await optionB.asElement()?.click();
const textarea = await page.$("textarea");
await textarea?.click();
await page.type("textarea", "本卷用于验证 AI 批改与解析链路是否打通。").catch(() => {});
await wait(400);
await clickText("交卷");
await wait(600);
await clickText("确定交卷");
await page.waitForFunction(() => location.pathname.endsWith("/result"), { timeout: 20000 });
await wait(1500);
// 无材料的大题：一次显示一题，先切到第 2 题（论述题）再看 AI 批改
const testChip = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find(
      (node) => (node.textContent ?? "").trim().startsWith("2"),
    ) ?? null,
);
await testChip.asElement()?.click();
await wait(500);
const testResultText = await page.evaluate(() => document.body.innerText);
check("新试卷 AI 批改主观题", testResultText.includes("mock 批改"), "");
await shot("08-import-result");

const explainClicked = await clickText("让 AI 写讲解");
check("无解析题目出现「让 AI 写讲解」", explainClicked);
await wait(1200);
const explainedText = await page.evaluate(() => document.body.innerText);
check("AI 解析写入结果页", explainedText.includes("mock 解析"), "");
await shot("09-ai-explanation");

// ---------- 7) 设置页
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle2" });
await clickText("AI 设置");
await wait(400);
await shot("10-settings");
const settingsText = await page.evaluate(() => document.body.innerText);
check("设置页读到已配置服务", settingsText.includes("Mock 模型"), "");

// 错误提示：缺密钥 / 上游 401 / 顶部通知
const missingKey = await page.evaluate(async () => {
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      protocol: "openai",
      baseUrl: "https://example.invalid/v1",
      model: "whatever",
      providerId: "no-such-provider",
      messages: [{ role: "user", content: "hi" }],
    }),
  });
  return { status: response.status, payload: await response.json() };
});
check(
  "缺密钥时给出可操作提示",
  String(missingKey.payload?.error ?? "").includes("API Key"),
  `status=${missingKey.status}`,
);

const badKey = await page.evaluate(async () => {
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      protocol: "openai",
      baseUrl: "http://127.0.0.1:3210/v1",
      apiKey: "bad-key",
      providerId: "no-such-provider",
      model: "mock-1",
      messages: [{ role: "user", content: "hi" }],
    }),
  });
  return { status: response.status, payload: await response.json() };
});
check(
  "上游 401 时提示重新保存密钥",
  String(badKey.payload?.error ?? "").includes("API Key 无效"),
  `status=${badKey.status}`,
);

await page.evaluate(() => {
  window.dispatchEvent(
    new CustomEvent("tsukuquiz:notice", {
      detail: { kind: "error", text: "mock 通知：测试错误提示" },
    }),
  );
});
await wait(300);
const toastSeen = await page.evaluate(() =>
  document.body.innerText.includes("mock 通知：测试错误提示"),
);
check("错误以顶部通知显示", toastSeen);
await shot("10c-notice");

// 一键获取模型
const providerBtn = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find((node) =>
      (node.textContent ?? "").includes("Mock 模型"),
    ) ?? null,
);
await providerBtn.asElement()?.click();
await wait(300);
await clickText("一键获取模型");
await wait(1200);
const fetchedText = await page.evaluate(() => document.body.innerText);
const textareaValue = await page.evaluate(
  () => document.querySelector("textarea")?.value ?? "",
);
check("一键获取模型写入列表", fetchedText.includes("已获取") && textareaValue.includes("mock-2"), textareaValue);
await shot("10b-settings-models");

check("无控制台错误", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(failures.length === 0 ? "ALL CHECKS PASSED" : `FAILURES: ${failures.join(", ")}`);
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
