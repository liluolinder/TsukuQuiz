import localFont from "next/font/local";

/**
 * 中文：HarmonyOS Sans SC（本地字体，next/font 负责指纹化文件名，
 * 静态导出到 GitHub Pages 时子路径也能正确加载）。
 */
export const harmony = localFont({
  src: [
    { path: "../fonts/HarmonyOS_Sans_SC_Regular.ttf", weight: "400", style: "normal" },
    { path: "../fonts/HarmonyOS_Sans_SC_Medium.ttf", weight: "500", style: "normal" },
    { path: "../fonts/HarmonyOS_Sans_SC_Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-harmony",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
});

/** 英文 / 数字：JetBrains Mono。 */
export const jetbrains = localFont({
  src: [
    { path: "../fonts/JetBrainsMono-Regular.ttf", weight: "400", style: "normal" },
    { path: "../fonts/JetBrainsMono-Medium.ttf", weight: "500", style: "normal" },
    { path: "../fonts/JetBrainsMono-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-jetbrains",
  display: "swap",
  fallback: ["Arial"],
  // 只让 JetBrains 覆盖拉丁/数字/常用标点，中文（含标点）继续落到 HarmonyOS
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2000-206F, U+2074, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});
