"use client";

import type { ReactNode } from "react";

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "warning" | "danger" | "success" | "info";
}) {
  const tones: Record<string, string> = {
    neutral: "border-line bg-white/5 text-muted",
    accent: "border-accent/35 bg-accent/12 text-accent",
    warning: "border-warning/35 bg-warning/12 text-warning",
    danger: "border-danger/35 bg-danger/12 text-danger",
    success: "border-accent/35 bg-accent/12 text-accent",
    info: "border-info/35 bg-info/12 text-info",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[11px] leading-none ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Button({
  children,
  onClick,
  kind = "secondary",
  size = "md",
  disabled,
  title,
  className = "",
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  disabled?: boolean;
  title?: string;
  className?: string;
  type?: "button" | "submit";
}) {
  const kinds: Record<string, string> = {
    primary:
      "bg-accent text-[#04120b] hover:bg-[#93ecb9] border-transparent font-medium shadow-[0_6px_20px_-8px_rgba(126,226,168,.6)]",
    secondary: "border-line bg-white/5 text-body hover:bg-white/10",
    ghost: "border-transparent text-muted hover:bg-white/5 hover:text-body",
    danger: "border-danger/40 bg-danger/10 text-danger hover:bg-danger/16",
  };
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] border transition disabled:cursor-not-allowed disabled:opacity-40 ${
        size === "sm" ? "px-2.5 py-1 text-[12px]" : "px-3.5 py-2 text-[13px]"
      } ${kinds[kind]} ${className}`}
    >
      {children}
    </button>
  );
}

export function ProgressBar({ value, height = 6 }: { value: number; height?: number }) {
  const percent = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="w-full overflow-hidden rounded-full bg-white/8" style={{ height }}>
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-300"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export function ScoreRing({
  score,
  total,
  size = 128,
}: {
  score: number;
  total: number;
  size?: number;
}) {
  const ratio = total > 0 ? Math.max(0, Math.min(1, score / total)) : 0;
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference * ratio} ${circumference}`}
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className="text-[26px] font-semibold leading-none text-body">{Math.round(score * 10) / 10}</span>
        <span className="mt-1 text-[11px] text-faint">/ {total} 分</span>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center gap-3 px-8 py-14 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-white/4 text-faint">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M4 6.5A1.5 1.5 0 0 1 5.5 5H10l2 2h6.5A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z" />
        </svg>
      </div>
      <div className="text-[15px] font-medium text-body">{title}</div>
      {hint ? <div className="max-w-md text-[13px] leading-relaxed text-faint">{hint}</div> : null}
      {action}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12px] text-muted">{label}</span>
      {children}
      {hint ? <span className="text-[11px] text-faint">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  "w-full rounded-[10px] border border-line bg-black/30 px-3 py-2 text-[13px] text-body outline-none transition placeholder:text-faint focus:border-accent/50 focus:ring-2 focus:ring-accent/15";

export function Divider({ className = "" }: { className?: string }) {
  return <div className={`h-px w-full bg-line ${className}`} />;
}
