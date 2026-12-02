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
  if (!element) {
    console.log("MISSING BUTTON", label);
    return false;
  }
  await element.click();
  await wait(450);
  return true;
};

await page.goto(`${BASE}/settings`, { waitUntil: "networkidle2" });
await wait(900);
await page.screenshot({ path: path.join(OUT, "30-settings-display-dark.png") });
console.log("shot 30");

// 浅色
await click("浅色");
await page.screenshot({ path: path.join(OUT, "31-settings-display-light.png") });
console.log("shot 31");

// 大字号
await click("大");
await page.screenshot({ path: path.join(OUT, "32-settings-light-largefont.png") });
console.log("shot 32");

// AI 设置
await click("AI 设置");
await page.screenshot({ path: path.join(OUT, "33-settings-ai-light.png") });
console.log("shot 33");

// 浅色下的题库
await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
await wait(700);
await page.screenshot({ path: path.join(OUT, "34-library-light.png") });
console.log("shot 34");

// 浅色下的做题页
await page.goto(`${BASE}/papers/cet6-2026-06-set3-full/quiz`, { waitUntil: "networkidle2" });
await wait(900);
await page.screenshot({ path: path.join(OUT, "35-quiz-light.png") });
console.log("shot 35");

// 回到深色 + 标准
await page.evaluate(() => {
  localStorage.setItem("tsukuquiz.theme", "dark");
  localStorage.setItem("tsukuquiz.fs", "md");
});
await page.reload({ waitUntil: "networkidle2" });
await wait(600);
await page.screenshot({ path: path.join(OUT, "36-quiz-dark.png") });
console.log("shot 36");

await browser.close();
