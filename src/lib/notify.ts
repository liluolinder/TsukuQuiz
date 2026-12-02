"use client";

/** 轻量全局通知：任何地方 notify(...) → 顶部浮层提示（错误不自动消失太快）。 */

export type NoticeKind = "error" | "success" | "info";

export type NoticeDetail = {
  kind: NoticeKind;
  text: string;
};

export const NOTICE_EVENT = "tsukuquiz:notice";

export function notify(kind: NoticeKind, text: string): void {
  if (typeof window === "undefined" || !text) return;
  window.dispatchEvent(new CustomEvent<NoticeDetail>(NOTICE_EVENT, { detail: { kind, text } }));
}

export function notifyError(text: string): void {
  notify("error", text);
}

export function notifySuccess(text: string): void {
  notify("success", text);
}
