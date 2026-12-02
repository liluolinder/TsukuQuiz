import http from "node:http";

/** 本地 mock 模型服务：按请求里的 questionId 回固定格式的批改/解析，用于端到端验证 AI 链路。 */
const server = http.createServer((request, response) => {
  // 模型列表：给「一键获取模型」用
  if (request.method === "GET" && (request.url ?? "").includes("/models")) {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ data: [{ id: "mock-1" }, { id: "mock-2" }] }));
    return;
  }
  let body = "";
  request.on("data", (chunk) => {
    body += chunk;
  });
  request.on("end", () => {
    let prompt = body;
    try {
      const parsed = JSON.parse(body);
      prompt = (parsed.messages ?? []).map((message) => message.content ?? "").join("\n");
    } catch {
      // 非 JSON 请求就直接用原文
    }
    const ids = [...prompt.matchAll(/"questionId"\s*:\s*"([^"]+)"/g)].map((match) => match[1]);
    const isGrading = prompt.includes("请批改下面");
    const payload = {
      overview: "mock 本大题分析：本大题主要考词义辨析与上下文搭配，错题集中在近义词干扰项；建议先背高频词再回看定位句。",
      ...(isGrading
        ? {
            grades: ids.map((id) => ({
              questionId: id,
              score: 1,
              correct: false,
              feedback: `mock 批改：${id} 已阅，论证需再收紧。`,
            })),
          }
        : {
            explanations: ids.map((id) => ({
              questionId: id,
              explanation: `mock 解析：${id} 的依据在第 2 段，正确项与原文同义替换。`,
            })),
          }),
    };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }));
  });
});

server.listen(3210, "127.0.0.1", () => {
  console.log("mock ai listening on http://127.0.0.1:3210");
});
