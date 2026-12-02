/** 托管模型服务密钥：只在设置页保存时走一次，之后的 AI 请求只带 providerId。 */

import type { NextRequest } from "next/server";
import { listServerKeyIds, setServerKey } from "@/lib/server-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  providerId?: string;
  apiKey?: string;
};

export async function GET(): Promise<Response> {
  const ids = await listServerKeyIds();
  return Response.json({ ids });
}

export async function POST(request: NextRequest): Promise<Response> {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const providerId = (body.providerId ?? "").trim();
  if (!providerId) return Response.json({ error: "providerId 不能为空" }, { status: 400 });
  try {
    await setServerKey(providerId, body.apiKey ?? "");
    return Response.json({ ok: true, ids: await listServerKeyIds() });
  } catch (failure) {
    return Response.json(
      { error: failure instanceof Error ? failure.message : String(failure) },
      { status: 500 },
    );
  }
}
