"use client";

/** 全局状态：试卷 / 作答记录 / 设置（全部落 IndexedDB）。 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { parsePaperText, serializePaper } from "./tsq";
import {
  DEFAULT_SETTINGS,
  deletePaperRow,
  flag,
  loadAttempts,
  loadPapers,
  loadSettings,
  saveAttempt as persistAttempt,
  savePaper as persistPaper,
  saveSettingsRow,
  setFlag,
  type Settings,
} from "./storage";
import { AI_AVAILABLE } from "./ai";
import type { Attempt, Paper, QuestionGrade } from "./types";

/** 静态导出（GitHub Pages）部署在子路径，public 下的资源要带 basePath。 */
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const SAMPLE_FILES = [
  "cet6-2026-06-set3.tsq",
  "english_reading_comprehension.tsq",
  "demo-computer.tsq",
];

type ImportResult = { ok: boolean; message: string; warnings: string[] };

type Store = {
  ready: boolean;
  papers: Paper[];
  attempts: Attempt[];
  settings: Settings;
  importPaper: (text: string, fileName?: string) => Promise<ImportResult>;
  deletePaper: (paperId: string) => Promise<void>;
  updateSettings: (settings: Settings) => Promise<void>;
  startAttempt: (paperId: string) => Promise<Attempt>;
  saveAttempt: (attempt: Attempt) => Promise<void>;
  latestAttempt: (paperId: string) => Attempt | undefined;
  openAttempt: (paperId: string) => Attempt | undefined;
  latestGraded: (paperId: string) => Attempt | undefined;
  attemptsOf: (paperId: string) => Attempt[];
  attemptedPaperIds: Set<string>;
};

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  const seedSamples = useCallback(async () => {
    const seeded = await flag("seeded-samples-v2");
    if (seeded) return;
    for (const file of SAMPLE_FILES) {
      try {
        const response = await fetch(`${BASE_PATH}/samples/${file}`, { cache: "no-cache" });
        if (!response.ok) continue;
        const text = await response.text();
        const parsed = parsePaperText(text);
        if (!parsed.ok) continue;
        if (parsed.issues.some((issue) => issue.severity === "error")) continue;
        await persistPaper(parsed.paper);
      } catch {
        // 示例缺失不影响主流程
      }
    }
    await setFlag("seeded-samples-v2", true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await seedSamples();
        const [loadedPapers, loadedAttempts, loadedSettings] = await Promise.all([
          loadPapers(),
          loadAttempts(),
          loadSettings(),
        ]);
        if (cancelled) return;
        setPapers(loadedPapers);
        setAttempts(loadedAttempts);
        setSettings(loadedSettings);
        // 老数据迁移：本地还留着明文的服务密钥 → 托管到本地服务端，并从设置里清掉
        const pending = AI_AVAILABLE
          ? loadedSettings.providers.filter((provider) => provider.apiKey.trim())
          : [];
        if (pending.length > 0) {
          const hosted = await fetch("/api/keys")
            .then((response) => response.json())
            .then((payload: { ids?: string[] }) => payload.ids ?? [])
            .catch(() => [] as string[]);
          const toHost = pending.filter((provider) => !hosted.includes(provider.id));
          if (toHost.length > 0) {
            await Promise.all(
              toHost.map((provider) =>
                fetch("/api/keys", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ providerId: provider.id, apiKey: provider.apiKey }),
                }).catch(() => null),
              ),
            );
            const migrated = {
              ...loadedSettings,
              providers: loadedSettings.providers.map((provider) => ({ ...provider, apiKey: "" })),
            };
            setSettings(migrated);
            await saveSettingsRow(migrated);
          }
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seedSamples]);

  const importPaper = useCallback(
    async (text: string, fileName?: string): Promise<ImportResult> => {
      const parsed = parsePaperText(text);
      if (!parsed.ok) {
        return { ok: false, message: parsed.error, warnings: [] };
      }
      const errors = parsed.issues.filter((issue) => issue.severity === "error");
      if (errors.length > 0) {
        return {
          ok: false,
          message: `${errors.length} 处结构错误：${errors
            .slice(0, 3)
            .map((issue) => `${issue.path} ${issue.message}`)
            .join("；")}`,
          warnings: [],
        };
      }
      const paper = parsed.paper;
      if (!paper.meta.title.trim()) {
        paper.meta.title = fileName?.replace(/\.tsq$/i, "") ?? "未命名试卷";
      }
      const taken = new Set(papers.map((item) => item.meta.id));
      let id = paper.meta.id;
      let suffix = 1;
      while (taken.has(id)) {
        id = `${paper.meta.id}-${suffix++}`;
      }
      paper.meta.id = id;
      paper.meta.updatedAt = Date.now();
      await persistPaper(paper);
      setPapers((current) => [paper, ...current]);
      return {
        ok: true,
        message: `已导入「${paper.meta.title}」（${paper.questions.length} 题）`,
        warnings: parsed.issues.map((issue) => `${issue.path}：${issue.message}`),
      };
    },
    [papers],
  );

  const deletePaper = useCallback(async (paperId: string) => {
    await deletePaperRow(paperId);
    setPapers((current) => current.filter((paper) => paper.meta.id !== paperId));
    setAttempts((current) => current.filter((attempt) => attempt.paperId !== paperId));
  }, []);

  const updateSettings = useCallback(async (next: Settings) => {
    setSettings(next);
    await saveSettingsRow(next);
  }, []);

  const saveAttempt = useCallback(async (attempt: Attempt) => {
    await persistAttempt(attempt);
    setAttempts((current) => {
      const others = current.filter((item) => item.id !== attempt.id);
      return [attempt, ...others].sort((a, b) => b.startedAt - a.startedAt);
    });
  }, []);

  const startAttempt = useCallback(
    async (paperId: string): Promise<Attempt> => {
      const now = Date.now();
      const attempt: Attempt = {
        id: `attempt-${now}-${Math.random().toString(36).slice(2, 7)}`,
        paperId,
        startedAt: now,
        submittedAt: 0,
        status: "in_progress",
        currentIndex: 0,
        elapsedMs: 0,
        answers: {},
        flagged: [],
        grades: {},
      };
      await saveAttempt(attempt);
      return attempt;
    },
    [saveAttempt],
  );

  const attemptsOf = useCallback(
    (paperId: string) =>
      attempts
        .filter((attempt) => attempt.paperId === paperId)
        .sort((a, b) => b.startedAt - a.startedAt),
    [attempts],
  );

  const latestAttempt = useCallback(
    (paperId: string) => attemptsOf(paperId)[0],
    [attemptsOf],
  );

  const openAttempt = useCallback(
    (paperId: string) => attemptsOf(paperId).find((attempt) => attempt.status !== "graded"),
    [attemptsOf],
  );

  const latestGraded = useCallback(
    (paperId: string) => attemptsOf(paperId).find((attempt) => attempt.status === "graded"),
    [attemptsOf],
  );

  const attemptedPaperIds = useMemo(
    () => new Set(attempts.filter((attempt) => attempt.status !== "in_progress").map((a) => a.paperId)),
    [attempts],
  );

  const value = useMemo<Store>(
    () => ({
      ready,
      papers,
      attempts,
      settings,
      importPaper,
      deletePaper,
      updateSettings,
      startAttempt,
      saveAttempt,
      latestAttempt,
      openAttempt,
      latestGraded,
      attemptsOf,
      attemptedPaperIds,
    }),
    [
      ready,
      papers,
      attempts,
      settings,
      importPaper,
      deletePaper,
      updateSettings,
      startAttempt,
      saveAttempt,
      latestAttempt,
      openAttempt,
      latestGraded,
      attemptsOf,
      attemptedPaperIds,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore 必须在 StoreProvider 内使用");
  return store;
}

/** 下载 .tsq。 */
export function downloadPaper(paper: Paper): void {
  const blob = new Blob([serializePaper(paper)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const safe = paper.meta.title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80) || "paper";
  anchor.href = url;
  anchor.download = `${safe}.tsq`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** 一次作答的得分与统计。 */
export function attemptSummary(attempt: Attempt | undefined) {
  if (!attempt) return null;
  const grades = Object.values(attempt.grades) as QuestionGrade[];
  const score = grades.reduce((sum, grade) => sum + grade.score, 0);
  const fullScore = grades.reduce((sum, grade) => sum + grade.fullScore, 0);
  const correct = grades.filter((grade) => grade.correct).length;
  return { score, fullScore, correct, graded: grades.length };
}
