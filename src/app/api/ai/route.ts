/** 模型服务代理：浏览器不直连上游（避开 CORS）；密钥可托管在服务端，AI 请求只带 providerId。 */

import type { NextRequest } from "next/server";
import { getServerKey } from "@/lib/server-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type Body = {
  protocol?: "openai" | "anthropic";
  baseUrl?: string;
  apiKey?: string;
  providerId?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  messages?: ChatMessage[];
  stream?: boolean;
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

/** 从一条上游 SSE `data:` 里取增量文本。 */
function deltaFromEvent(protocol: "openai" | "anthropic", raw: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return "";
  }
  if (protocol === "anthropic") {
    const event = parsed as { type?: string; delta?: { text?: string } };
    return event.type === "content_block_delta" ? event.delta?.text ?? "" : "";
  }
  const data = parsed as { choices?: { delta?: { content?: string } }[] };
  return data.choices?.[0]?.delta?.content ?? "";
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

  // 优先用服务端托管的密钥；只有临时请求（如首次保存前）才接受明文 apiKey
  const providerId = (body.providerId ?? "").trim();
  const hostedKey = providerId ? await getServerKey(providerId) : undefined;
  const apiKey = hostedKey ?? (body.apiKey ?? "").trim();

  // 非本机服务必须带密钥；缺了就直接说清楚，别让上游回一个看不懂的 401
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?/i.test(baseUrl);
  if (!apiKey && !isLocal) {
    return Response.json(
      {
        error:
          `没有找到这个模型服务的 API Key（${providerId || "未指定服务"}）。\n` +
          "请到「设置 → AI 设置」重新填写 API Key 并点「保存设置」，密钥会托管到本地服务端；" +
          "如果刚才换过浏览器/清过缓存，需要重新填一次。",
      },
      { status: 400 },
    );
  }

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
    if (apiKey) headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    payload = {
      model,
      max_tokens: body.maxTokens ?? 2048,
      temperature: body.temperature ?? 0.2,
      messages: dialogue,
      ...(system ? { system } : {}),
    };
  } else {
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    payload = {
      model,
      messages,
      temperature: body.temperature ?? 0.2,
      max_tokens: body.maxTokens ?? 2048,
      stream: Boolean(body.stream),
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180_000);

  /* ---------- 流式：把上游分块归一化成 data: {"delta":"..."} ---------- */
  if (body.stream) {
    let upstream: Response;
    try {
      upstream = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (failure) {
      clearTimeout(timeout);
      return Response.json(
        { error: failure instanceof Error ? failure.message : String(failure) },
        { status: 502 },
      );
    }
    if (!upstream.ok || !upstream.body) {
      clearTimeout(timeout);
      const detail = (await upstream.text().catch(() => "")).slice(0, 600);
      return Response.json(
        {
          error:
            `上游返回 ${upstream.status}：${detail || upstream.statusText}` +
            (upstream.status === 401 || upstream.status === 403
              ? "\n（提示：API Key 无效或已过期，请到「设置 → AI 设置」重新保存密钥）"
              : ""),
        },
        { status: 502 },
      );
    }
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(streamController) {
        let buffer = "";
        const emit = (delta: string) => {
          streamController.enqueue(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
        };
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let newline = buffer.indexOf("\n");
            while (newline >= 0) {
              const line = buffer.slice(0, newline).trim();
              buffer = buffer.slice(newline + 1);
              newline = buffer.indexOf("\n");
              if (!line.startsWith("data:")) continue;
              const raw = line.slice(5).trim();
              if (!raw || raw === "[DONE]") continue;
              const delta = deltaFromEvent(protocol, raw);
              if (delta) emit(delta);
            }
          }
          streamController.enqueue(encoder.encode("data: [DONE]\n\n"));
          streamController.close();
        } catch (failure) {
          const message = failure instanceof Error ? failure.message : String(failure);
          streamController.enqueue(
            encoder.encode(`data: ${JSON.stringify({ error: message })}\n\n`),
          );
          streamController.close();
        } finally {
          clearTimeout(timeout);
        }
      },
      cancel() {
        void reader.cancel();
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
      },
    });
  }

  /* ---------- 非流式 ---------- */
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
        {
          error:
            `上游返回 ${upstream.status}：${detail || upstream.statusText}` +
            (upstream.status === 401 || upstream.status === 403
              ? "\n（提示：API Key 无效或已过期，请到「设置 → AI 设置」重新保存密钥）"
              : ""),
        },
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
