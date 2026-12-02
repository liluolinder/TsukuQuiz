import path from "node:path";
import puppeteer from "puppeteer-core";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE = "http://127.0.0.1:8099/TsukuQuiz";
const OUT = "C:\\Project\\Web\\TsukuQuiz\\.scratch\\shots";

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ["--disable-gpu"],
  defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errors = [];
const failed = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
page.on("pageerror", (error) => errors.push(error.message));
page.on("response", (response) => {
  if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
});

await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
await wait(1500);
await page.screenshot({ path: path.join(OUT, "70-pages-library.png") });

const info = await page.evaluate(async () => {
  await document.fonts.ready;
  const bodyFont = getComputedStyle(document.body).fontFamily;
  const faces = Array.from(document.fonts).map((face) => `${face.family}:${face.status}`);
  const rootStyle = getComputedStyle(document.documentElement);
  return {
    bodyFont,
    harmonyVar: rootStyle.getPropertyValue("--font-harmony").trim().slice(0, 60),
    jetbrainsVar: rootStyle.getPropertyValue("--font-jetbrains").trim().slice(0, 60),
    faces,
  };
});
console.log("fonts:", JSON.stringify(info, null, 2));

// 进设置 → AI 设置，看在线版提示
await page.goto(`${BASE}/settings/`, { waitUntil: "networkidle2" });
await wait(900);
const aiTab = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button")).find(
      (node) => (node.textContent ?? "").trim() === "AI 设置",
    ) ?? null,
);
await aiTab.asElement()?.click();
await wait(500);
const settingsText = await page.evaluate(() => document.body.innerText);
console.log("static notice:", settingsText.includes("在线静态版"));
await page.screenshot({ path: path.join(OUT, "72-pages-settings.png") });

// 做题页（静态站）
await page.goto(`${BASE}/quiz/?id=cet6-2026-06-set3-full`, { waitUntil: "networkidle2" });
await wait(1800);
const quizText = await page.evaluate(() => document.body.innerText.slice(0, 80));
console.log("quiz text:", quizText.replace(/\s+/g, " "));
await page.screenshot({ path: path.join(OUT, "73-pages-quiz.png") });

console.log("404s:", failed.slice(0, 5));
console.log("console errors:", errors.length, errors.slice(0, 3));
await browser.close();
