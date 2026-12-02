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
  if (!element) {
    console.log("MISSING", label);
    return false;
  }
  await element.click();
  await wait(400);
  return true;
};

await page.goto(`${BASE}/papers/cet6-2026-06-set3-full/quiz`, { waitUntil: "networkidle2" });
await wait(1200);
await click("交卷");
await wait(400);
await click("确定交卷");
await wait(2500);
await page.screenshot({
  path: path.join(OUT, "50-result-header-ring.png"),
  clip: { x: 0, y: 0, width: 720, height: 110 },
});
console.log("shot 50", page.url());
await browser.close();
