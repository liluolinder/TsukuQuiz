import path from "node:path";
import puppeteer from "puppeteer-core";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE = "https://liluolinder.github.io/TsukuQuiz";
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
await wait(2500);
const library = await page.evaluate(async () => {
  await document.fonts.ready;
  const text = document.body.innerText;
  return {
    papers: (text.match(/(\d+) 份试卷/) ?? [])[1] ?? "?",
    hasSample: text.includes("英语六级"),
    fonts: Array.from(document.fonts)
      .filter((face) => face.status === "loaded")
      .map((face) => face.family)
      .filter((name, index, list) => list.indexOf(name) === index),
  };
});
console.log("library:", JSON.stringify(library));
await page.screenshot({ path: path.join(OUT, "80-live-library.png") });

// 进入第一份试卷 → 开始作答
const link = await page.$('a[href*="/paper/"]');
await link?.click();
await wait(1500);
console.log("detail url:", page.url());
await page.screenshot({ path: path.join(OUT, "81-live-detail.png") });

const startButton = await page.evaluateHandle(
  () =>
    Array.from(document.querySelectorAll("button, a")).find((node) =>
      (node.textContent ?? "").includes("开始做题") || (node.textContent ?? "").includes("继续上次作答"),
    ) ?? null,
);
await startButton.asElement()?.click();
await wait(2000);
console.log("quiz url:", page.url());
await page.screenshot({ path: path.join(OUT, "82-live-quiz.png") });

// 设置页
await page.goto(`${BASE}/settings/`, { waitUntil: "networkidle2" });
await wait(900);
const settingsText = await page.evaluate(() => document.body.innerText);
console.log("settings ok:", settingsText.includes("显示设置"), "| static notice:", settingsText.includes("在线静态版"));

console.log("404s:", failed.slice(0, 5));
console.log("console errors:", errors.length, errors.slice(0, 3));
await browser.close();
