/** 模型服务：拉取可用模型列表（GET /models 或 /v1/models），供设置页「一键获取模型」。 */

import type { NextRequest } from "next/server";
import { getServerKey } from "@/lib/server-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  protocol?: "openai" | "anthropic";
  baseUrl?: string;
  apiKey?: string;
  providerId?: string;
};

function modelsEndpoint(protocol: "openai" | "anthropic", baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (base.endsWith("/models")) return base;
  if (protocol === "anthropic") {
    if (base.endsWith("/v1")) return `${base}/models`;
    return `${base}/v1/models`;
  }
  if (base.endsWith("/chat/completions")) return base.replace(/\/chat\/completions$/, "/models");
  if (base.endsWith("/v1")) return `${base}/models`;
  return `${base}/v1/models`;
}

function extractModels(payload: unknown): string[] {
  const data = payload as {
    data?: unknown[];
    models?: unknown[];
    result?: unknown[];
  };
  const rows = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
  const ids: string[] = [];
  for (const row of rows) {
    if (typeof row === "string") {
      ids.push(row);
      continue;
    }
    if (row && typeof row === "object") {
      const record = row as Record<string, unknown>;
      const id = record.id ?? record.name ?? record.model;
      if (typeof id === "string" && id.trim()) ids.push(id.trim());
    }
  }
  return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
}

export async function POST(request: NextRequest): Promise<Response> {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const protocol = body.protocol === "anthropic" ? "anthropic" : "openai";
  const baseUrl = (body.baseUrl ?? "").trim();
  if (!baseUrl) return Response.json({ error: "未配置 Base URL" }, { status: 400 });

  const endpoint = modelsEndpoint(protocol, baseUrl);
  const providerId = (body.providerId ?? "").trim();
  const apiKey = (providerId ? await getServerKey(providerId) : undefined) ?? (body.apiKey ?? "").trim();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (protocol === "anthropic") {
    if (apiKey) headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (apiKey) {
    headers.authorization = `Bearer ${apiKey}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const upstream = await fetch(endpoint, { method: "GET", headers, signal: controller.signal });
    const raw = await upstream.text();
    if (!upstream.ok) {
      return Response.json(
        { error: `上游返回 ${upstream.status}：${raw.slice(0, 400) || upstream.statusText}` },
        { status: 502 },
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return Response.json({ error: `上游响应不是 JSON：${raw.slice(0, 200)}` }, { status: 502 });
    }
    const models = extractModels(parsed);
    if (models.length === 0) {
      return Response.json({ error: "上游没有返回模型列表" }, { status: 502 });
    }
    return Response.json({ models });
  } catch (failure) {
    const message =
      failure instanceof Error && failure.name === "AbortError"
        ? "获取模型超时"
        : failure instanceof Error
          ? failure.message
          : String(failure);
    return Response.json({ error: message }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
