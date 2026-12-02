import path from "node:path";
import puppeteer from "puppeteer-core";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE = "http://127.0.0.1:3100";
const OUT = "C:\\Project\\Web\\TsukuQuiz\\.scratch\\shots";

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--disable-gpu"],
  defaultViewport: { width: 1600, height: 1000 },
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
  await wait(400);
  return true;
};

// 题目导航：写作第一位
await page.goto(`${BASE}/papers/cet6-2026-06-set3-full/quiz`, { waitUntil: "networkidle2" });
await wait(900);
await page.screenshot({ path: path.join(OUT, "40-quiz-writing-first.png") });
const navBtn = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find((node) =>
      (node.textContent ?? "").includes("题目导航"),
    ) ?? null,
);
await navBtn.asElement()?.click();
await wait(500);
await page.screenshot({ path: path.join(OUT, "41-navigator-writing-first.png") });
await page.keyboard.press("Escape");
await wait(300);

// AI 设置：一键获取模型
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle2" });
await click("AI 设置");
await click("+ 添加");
await wait(600);
const providerPanel = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find((node) =>
      (node.textContent ?? "").includes("一键获取模型"),
    ) ?? null,
);
providerPanel.asElement()?.click();
await wait(1200);
await page.screenshot({ path: path.join(OUT, "42-settings-ai-models.png") });
console.log("shots done");
await browser.close();
