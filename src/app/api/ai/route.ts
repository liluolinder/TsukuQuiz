/** 模型服务代理：浏览器不直连上游（避开 CORS），密钥只在本地请求体里过一遍。 */

import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type Body = {
  protocol?: "openai" | "anthropic";
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  messages?: ChatMessage[];
};

function resolveEndpoint(protocol: "openai" | "anthropic", baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (protocol === "anthropic") {
    if (base.endsWith("/messages")) return base;
    if (base.endsWith("/v1")) return `${base}/messages`;
    return `${base}/v1/messages`;
  }
  if (base.endsWith("/chat/completions")) return base;
  if (base.endsWith("/v1")) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

function textFromOpenAi(payload: unknown): string {
  const data = payload as {
    choices?: { message?: { content?: string | { type?: string; text?: string }[] } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text ?? ""))
      .join("")
      .trim();
  }
  return "";
}

function textFromAnthropic(payload: unknown): string {
  const data = payload as { content?: { type?: string; text?: string }[] };
  return (data.content ?? [])
    .map((part) => (part?.type === "text" ? part.text ?? "" : ""))
    .join("")
    .trim();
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
  const model = (body.model ?? "").trim();
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!baseUrl) return Response.json({ error: "未配置 Base URL" }, { status: 400 });
  if (!model) return Response.json({ error: "未配置模型" }, { status: 400 });
  if (messages.length === 0) return Response.json({ error: "messages 为空" }, { status: 400 });

  const endpoint = resolveEndpoint(protocol, baseUrl);
  const headers: Record<string, string> = { "content-type": "application/json" };
  let payload: Record<string, unknown>;

  if (protocol === "anthropic") {
    const system = messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n\n");
    const dialogue = messages
      .filter((message) => message.role !== "system")
      .map((message) => ({ role: message.role, content: message.content }));
    if (body.apiKey) headers["x-api-key"] = body.apiKey;
    headers["anthropic-version"] = "2023-06-01";
    payload = {
      model,
      max_tokens: body.maxTokens ?? 2048,
      temperature: body.temperature ?? 0.2,
      messages: dialogue,
      ...(system ? { system } : {}),
    };
  } else {
    if (body.apiKey) headers.authorization = `Bearer ${body.apiKey}`;
    payload = {
      model,
      messages,
      temperature: body.temperature ?? 0.2,
      max_tokens: body.maxTokens ?? 2048,
      stream: false,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180_000);
  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const raw = await upstream.text();
    if (!upstream.ok) {
      const detail = raw.slice(0, 600);
      return Response.json(
        { error: `上游返回 ${upstream.status}：${detail || upstream.statusText}` },
        { status: 502 },
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return Response.json({ error: `上游响应不是 JSON：${raw.slice(0, 300)}` }, { status: 502 });
    }
    const text = protocol === "anthropic" ? textFromAnthropic(parsed) : textFromOpenAi(parsed);
    if (!text) {
      return Response.json({ error: "上游没有返回文本内容" }, { status: 502 });
    }
    return Response.json({ text });
  } catch (failure) {
    const message =
      failure instanceof Error && failure.name === "AbortError"
        ? "模型服务超时"
        : failure instanceof Error
          ? failure.message
          : String(failure);
    return Response.json({ error: message }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
