import path from "node:path";
import puppeteer from "puppeteer-core";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE = "http://127.0.0.1:3100";
const OUT = "C:\\Project\\Web\\TsukuQuiz\\.scratch\\shots";

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--disable-gpu"],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 2 },
});
const page = await browser.newPage();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const click = async (label) => {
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
  await wait(350);
  return true;
};

await page.goto(`${BASE}/papers/cet6-2026-06-set3-full/quiz`, { waitUntil: "networkidle2" });
await wait(1200);
await click("下一题");
await wait(800);

// 选中第一段 → 高亮
await page.evaluate(() => {
  const paragraph = document.querySelector("[data-block]");
  const first = paragraph?.firstChild;
  if (!paragraph || !first) return;
  const range = document.createRange();
  range.setStart(first, 0);
  range.setEnd(first, Math.min(26, first.textContent?.length ?? 0));
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  paragraph.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
});
await wait(400);
await page.screenshot({ path: path.join(OUT, "60-selection-toolbar.png") });
await page.click('button[title="蓝色"]');
await wait(200);
await click("高亮");
await wait(500);

// 再选一段 → 批注
await page.evaluate(() => {
  const paragraph = document.querySelector("[data-block]");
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
    if (!startNode && 32 <= cursor + length) {
      startNode = textNode;
      startOffset = Math.max(0, 32 - cursor);
    }
    if (!endNode && 78 <= cursor + length) {
      endNode = textNode;
      endOffset = Math.max(0, 78 - cursor);
    }
    cursor += length;
  }
  if (!startNode || !endNode) return;
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  paragraph.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
});
await wait(400);
await page.click('button[title="红色"]');
await wait(200);
await click("批注");
await wait(250);
await page.click("textarea");
await page.keyboard.type("定位句：how much of a ___ zone → 看 zone 的定语");
await click("保存批注");
await wait(600);
await page.screenshot({ path: path.join(OUT, "61-annotation-highlight.png") });
await page.screenshot({
  path: path.join(OUT, "61b-annotation-colors.png"),
  clip: { x: 80, y: 250, width: 1060, height: 150 },
});

// 点标记看批注
const mark = await page.$("mark[data-annotation-id]");
await mark?.click();
await wait(400);
await page.screenshot({ path: path.join(OUT, "62-annotation-popover.png") });
console.log("shots done");
await browser.close();
