/** 服务端密钥托管：AI 请求只带 providerId，密钥不进浏览器请求体。 */

import { promises as fs } from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), ".data");
const KEY_FILE = path.join(DATA_DIR, "keys.json");

type KeyStore = Record<string, string>;

async function readStore(): Promise<KeyStore> {
  try {
    const raw = await fs.readFile(KEY_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const store: KeyStore = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value) store[id] = value;
    }
    return store;
  } catch {
    return {};
  }
}

async function writeStore(store: KeyStore): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(KEY_FILE, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

/** 取某个模型服务的密钥（不存在返回 undefined）。 */
export async function getServerKey(providerId: string): Promise<string | undefined> {
  if (!providerId) return undefined;
  const store = await readStore();
  const value = store[providerId];
  return value && value.trim() ? value : undefined;
}

/** 写入/覆盖密钥；空串表示删除。 */
export async function setServerKey(providerId: string, apiKey: string): Promise<void> {
  const id = providerId.trim();
  if (!id) throw new Error("providerId 不能为空");
  const store = await readStore();
  const key = apiKey.trim();
  if (key) {
    store[id] = key;
  } else {
    delete store[id];
  }
  await writeStore(store);
}

/** 已托管密钥的 provider id 列表（不返回密钥本身）。 */
export async function listServerKeyIds(): Promise<string[]> {
  const store = await readStore();
  return Object.keys(store).sort();
}
