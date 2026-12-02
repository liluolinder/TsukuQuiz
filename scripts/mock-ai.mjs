import http from "node:http";

const WORD_ZH = { buffer: "缓冲", potential: "潜在", proximity: "距离", rigid: "刻板的", trait: "特质" };

/** 本地 mock 模型服务：支持非流式 JSON、流式 SSE（讲解）与模型列表，用于端到端验证。 */
const OVERVIEW_TEXT =
  "mock 本大题分析：这一大题考词义辨析与上下文搭配。1) 先通读全段抓主线，按空格前后判断词性；" +
  "2) 用句内线索（并列、转折、定语从句）缩小范围；3) 最后用固定搭配核对，排除近义词干扰。";
const TEACH_TEXT =
  "mock 解析：1) 题干翻译：这句话的意思是「你偏好多大的缓冲距离」。2) 选项翻译：A 查明 B 缓冲 C 相关 D 渴望……" +
  "3) 解题步骤：定位句 → 同义替换 → 得出答案 B。4) 易错点：statistics 是复数，被 a 排除。";

const TRANSLATION_TEXT =
  "【译】在一个温暖的十月早晨，丹尼尔·阿戈克在苏丹南部瓦尼约克的学校里又迎来了令人失望的一天。" +
  "他原本计划教学生电脑技能，却因为柴油发电机不可靠、所在地区没有市政电网而被迫取消课程。";
function translationText(prompt) {
  const match = prompt.match(/__\d{1,3}__ = ([A-Za-z][A-Za-z\-']*)（([A-Za-z])）/);
  if (!match) return TRANSLATION_TEXT;
  const word = WORD_ZH[match[1].toLowerCase()] ?? match[1];
  return `【译】想象一下，你和一位陌生人坐在沙发上。你会坐得离对方多近？事实证明，你偏好多大的${word}区域，可能很能说明你的性格。`;
}

const server = http.createServer((request, response) => {
  // 模拟密钥无效：用来验证错误提示
  if ((request.headers.authorization ?? "").includes("bad-key")) {
    response.writeHead(401, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        error: {
          code: "invalid_api_key",
          message: "invalid or missing OmniGate API key",
          param: null,
          type: "invalid_request_error",
        },
      }),
    );
    return;
  }

  if (request.method === "GET" && (request.url ?? "").includes("/models")) {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ data: [{ id: "mock-1" }, { id: "mock-2" }] }));
    return;
  }

  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {
      // 忽略
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const prompt = messages.map((message) => message.content ?? "").join("\n");
    const ids = [...prompt.matchAll(/"questionId"\s*:\s*"([^"]+)"/g)].map((match) => match[1]);
    const isOverview = prompt.includes("本大题解题总纲");
    const isTranslation = prompt.includes("英语翻译老师");
    const isGrading = prompt.includes("请批改下面") || prompt.includes("批改下面");

    if (body.stream) {
      const text = isTranslation ? translationText(prompt) : isOverview ? OVERVIEW_TEXT : TEACH_TEXT;
      response.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      const chunks = text.match(/[\s\S]{1,10}/g) ?? [text];
      let index = 0;
      const timer = setInterval(() => {
        if (index >= chunks.length) {
          clearInterval(timer);
          response.write("data: [DONE]\n\n");
          response.end();
          return;
        }
        response.write(
          `data: ${JSON.stringify({ choices: [{ delta: { content: chunks[index] } }] })}\n\n`,
        );
        index += 1;
      }, 8);
      return;
    }

    const payload = isGrading
      ? {
          grades: ids.map((id) => ({
            questionId: id,
            score: 1,
            correct: false,
            feedback: `mock 批改：${id} 已阅，论证需再收紧。`,
          })),
        }
      : { overview: OVERVIEW_TEXT, explanations: ids.map((id) => ({ questionId: id, explanation: TEACH_TEXT })) };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }));
  });
});

server.listen(3210, "127.0.0.1", () => {
  console.log("mock ai listening on http://127.0.0.1:3210");
});
