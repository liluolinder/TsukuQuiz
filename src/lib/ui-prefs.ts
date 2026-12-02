"use client";

/** 显示偏好：深浅色 + 字号档位（存 localStorage，首屏由 layout 里的内联脚本应用）。 */

export type ThemeMode = "dark" | "light";
export type FontScale = "sm" | "md" | "lg" | "xl";

export const THEME_LABEL: Record<ThemeMode, string> = {
  dark: "深色",
  light: "浅色",
};

export const FONT_LABEL: Record<FontScale, string> = {
  sm: "小",
  md: "标准",
  lg: "大",
  xl: "特大",
};

const THEME_KEY = "tsukuquiz.theme";
const FONT_KEY = "tsukuquiz.fs";

export const DEFAULT_THEME: ThemeMode = "dark";
export const DEFAULT_FONT: FontScale = "md";

function isTheme(value: string | null): value is ThemeMode {
  return value === "dark" || value === "light";
}

function isFontScale(value: string | null): value is FontScale {
  return value === "sm" || value === "md" || value === "lg" || value === "xl";
}

export function readTheme(): ThemeMode {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return isTheme(value) ? value : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function readFontScale(): FontScale {
  if (typeof window === "undefined") return DEFAULT_FONT;
  try {
    const value = window.localStorage.getItem(FONT_KEY);
    return isFontScale(value) ? value : DEFAULT_FONT;
  } catch {
    return DEFAULT_FONT;
  }
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // 隐私模式下 localStorage 可能被禁，忽略即可
  }
}

export function applyFontScale(scale: FontScale): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.fs = scale;
  try {
    window.localStorage.setItem(FONT_KEY, scale);
  } catch {
    // 同上
  }
}

/** 首屏防闪：在 <head> 里同步执行，先按本地偏好设好 data-theme / data-fs。 */
export const PREFS_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var f=localStorage.getItem("${FONT_KEY}");document.documentElement.dataset.theme=(t==="light"?"light":"dark");document.documentElement.dataset.fs=(f==="sm"||f==="lg"||f==="xl"?f:"md");}catch(e){document.documentElement.dataset.theme="dark";document.documentElement.dataset.fs="md";}})();`;
