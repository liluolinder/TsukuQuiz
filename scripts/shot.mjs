import path from "node:path";
import puppeteer from "puppeteer-core";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE = "http://127.0.0.1:3100";
const OUT = "C:\\Project\\Web\\TsukuQuiz\\.scratch\\shots";

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--no-first-run", "--no-default-browser-check", "--disable-gpu"],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await page.goto(`${BASE}/papers/cet6-2026-06-set3-full/quiz`, { waitUntil: "networkidle2" });
await wait(900);
await page.screenshot({ path: path.join(OUT, "20-nav-paragraphs.png") });
console.log("shot 20");

const navButton = await page.evaluateHandle(() =>
  Array.from(document.querySelectorAll("button")).find((node) =>
    (node.textContent ?? "").includes("题目导航"),
  ) ?? null,
);
await navButton.asElement()?.click();
await wait(500);
await page.screenshot({ path: path.join(OUT, "21-navigator.png") });
console.log("shot 21");

// 关掉导航，翻到第 36 题看 A–P 段字母
await page.keyboard.press("Escape");
await wait(300);
for (let step = 0; step < 10; step += 1) {
  const next = await page.evaluateHandle(() =>
    Array.from(document.querySelectorAll("button")).find((node) => (node.textContent ?? "").trim() === "下一题") ?? null,
  );
  await next.asElement()?.click();
  await wait(120);
}
await wait(600);
await page.screenshot({ path: path.join(OUT, "22-matching-letters.png") });
console.log("shot 22");

await browser.close();
