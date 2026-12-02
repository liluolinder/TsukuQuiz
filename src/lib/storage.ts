/** 浏览器本地存储（IndexedDB）：试卷、作答记录、设置。 */

import type { Attempt, Paper } from "./types";

const DB_NAME = "tsukuquiz";
const DB_VERSION = 1;
const STORE_PAPERS = "papers";
const STORE_ATTEMPTS = "attempts";
const STORE_META = "meta";

export type ModelProfile = {
  id: string;
  displayName: string;
  protocol: "openai" | "anthropic";
  baseUrl: string;
  apiKey: string;
  models: string[];
};

export type Settings = {
  aiEnabled: boolean;
  activeProviderId: string;
  activeModel: string;
  temperature: number;
  maxTokens: number;
  timeoutSeconds: number;
  providers: ModelProfile[];
};

export const DEFAULT_SETTINGS: Settings = {
  aiEnabled: false,
  activeProviderId: "",
  activeModel: "",
  temperature: 0.2,
  maxTokens: 2048,
  timeoutSeconds: 90,
  providers: [],
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PAPERS)) {
        db.createObjectStore(STORE_PAPERS, { keyPath: "meta.id" });
      }
      if (!db.objectStoreNames.contains(STORE_ATTEMPTS)) {
        db.createObjectStore(STORE_ATTEMPTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("无法打开本地数据库"));
  });
}

async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  body: (objectStore: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = body(transaction.objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("本地存储操作失败"));
    });
  } finally {
    db.close();
  }
}

export async function loadPapers(): Promise<Paper[]> {
  const rows = await withStore<Paper[]>(STORE_PAPERS, "readonly", (store) => store.getAll());
  return rows.sort((a, b) => b.meta.updatedAt - a.meta.updatedAt);
}

export async function savePaper(paper: Paper): Promise<void> {
  await withStore<IDBValidKey>(STORE_PAPERS, "readwrite", (store) => store.put(paper));
}

export async function deletePaperRow(paperId: string): Promise<void> {
  await withStore<undefined>(STORE_PAPERS, "readwrite", (store) => store.delete(paperId));
  const attempts = await loadAttempts();
  for (const attempt of attempts) {
    if (attempt.paperId === paperId) {
      await deleteAttemptRow(attempt.id);
    }
  }
}

export async function loadAttempts(): Promise<Attempt[]> {
  const rows = await withStore<Attempt[]>(STORE_ATTEMPTS, "readonly", (store) => store.getAll());
  return rows.sort((a, b) => b.startedAt - a.startedAt);
}

export async function saveAttempt(attempt: Attempt): Promise<void> {
  await withStore<IDBValidKey>(STORE_ATTEMPTS, "readwrite", (store) => store.put(attempt));
}

export async function deleteAttemptRow(attemptId: string): Promise<void> {
  await withStore<undefined>(STORE_ATTEMPTS, "readwrite", (store) => store.delete(attemptId));
}

export async function loadSettings(): Promise<Settings> {
  const row = await withStore<{ key: string; value: Settings } | undefined>(
    STORE_META,
    "readonly",
    (store) => store.get("settings"),
  );
  const value = row?.value;
  if (!value) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...value,
    providers: (value.providers ?? []).map((provider) => ({
      ...provider,
      models: provider.models ?? [],
    })),
  };
}

export async function saveSettingsRow(settings: Settings): Promise<void> {
  await withStore<IDBValidKey>(STORE_META, "readwrite", (store) =>
    store.put({ key: "settings", value: settings }),
  );
}

export async function flag(key: string): Promise<boolean> {
  const row = await withStore<{ key: string; value: boolean } | undefined>(
    STORE_META,
    "readonly",
    (store) => store.get(key),
  );
  return row?.value === true;
}

export async function setFlag(key: string, value: boolean): Promise<void> {
  await withStore<IDBValidKey>(STORE_META, "readwrite", (store) => store.put({ key, value }));
}
