# TsukuQuiz 专用文件格式（`.tsq`）

`.tsq` 是 TsukuQuiz 的试卷文件，也是作答记录文件的容器格式（两者都用 UTF-8 JSON）。
扩展名 `.tsq`；编码 UTF-8（无 BOM）；对象字段顺序不敏感，序列化时按键名排序。

## 1. 试卷文件（`tsukuquiz.paper`）

```jsonc
{
  "format": "tsukuquiz.paper",
  "version": 1,
  "meta": {
    "id": "paper-20261112-001",        // 全局唯一（导入时生成，重名自动加后缀）
    "title": "仓颉语言基础测验",
    "subject": "仓颉语言",              // 学科/分类，可空
    "description": "第一章 · 基础语法",
    "author": "AI 生成",                // 来源：导入文件名 / 用户 / AI
    "createdAt": 1700000000000,         // 毫秒时间戳
    "updatedAt": 1700000000000,
    "tags": ["仓颉", "基础"]
  },
  "outline": {                          // 试题大纲（章节树，根 id 固定 "root"）
    "id": "root",
    "title": "试卷大纲",
    "children": [
      {
        "id": "ch1",
        "title": "第一章 基础语法",
        "children": [
          { "id": "ch1-s1", "title": "变量与类型", "children": [] }
        ]
      }
    ]
  },
  "materials": [                        // 多道小题共用的材料（阅读/案例）
    {
      "id": "m1",
      "title": "阅读材料",
      "content": { "blocks": [ { "kind": "paragraph", "text": "……" } ] }
    }
  ],
  "questions": [
    {
      "id": "q1",
      "type": "single_choice",          // 见 §4 题型编码
      "stem": {                          // 题干 = 内容块数组
        "blocks": [ { "kind": "paragraph", "text": "仓颉语言中用于声明不可变变量的是？" } ]
      },
      "materialId": "",                 // 空串 = 无共用材料
      "options": [                       // 选择题选项；判断题/主观题为空数组
        { "id": "A", "content": { "blocks": [ { "kind": "paragraph", "text": "var" } ] } },
        { "id": "B", "content": { "blocks": [ { "kind": "paragraph", "text": "let" } ] } }
      ],
      "blanks": [],                      // 填空题的填空位
      "reference": {
        "choiceIds": ["B"],              // 选择题标准答案（选项 id 列表）
        "judge": null,                   // 判断题标准答案 true/false；其它题型 null
        "text": "",                      // 填空/主观题参考答案
        "rubric": [],                    // 主观题评分要点
        "explanation": ""                // 试卷自带解析（交卷后才展示）
      },
      "outlineId": "ch1-s1",             // 归属大纲节点
      "tags": ["语法"],
      "difficulty": "easy",              // easy / medium / hard
      "score": 10,                        // 本题满分
      "source": "示例试卷.docx 第 1 页"    // 溯源信息，可空
    }
  ]
}
```

### 内容块（`blocks`）

| `kind` | 字段 | 说明 |
| --- | --- | --- |
| `paragraph` | `text` | 普通段落 |
| `quote` | `text` | 引用块 |
| `code` | `language`, `code` | 代码块 |
| `image` | `uri`, `caption` | 图片（本地路径或 http(s) URL） |
| `audio` | `uri`, `caption` | 听力音频（本地路径或 http(s) URL），见下 |

### 听力音频（`audio`）

`audio` 与 `image` 同构：只按 `uri` 引用外部音频文件，**不内嵌二进制**（`.tsq` 仍是纯文本 JSON）。

| 字段 | 说明 |
| --- | --- |
| `uri` | 本地绝对路径（如 `D:\\audio\\listening-01.mp3`）或 `http(s)` URL；为空时校验只给 `warning`，试卷仍可加载 |
| `caption` | 可空的音频说明（如「对话一」），界面可显示为播放器标题 |

```jsonc
{ "kind": "audio", "uri": "D:\\audio\\listening-01.mp3", "caption": "对话一" }
```

听力题建议的两种组织方式：

1. **多道小题共用一段音频**：把 `audio` 块放在 `materials` 里材料的内容块中
   （`material.content.blocks` 可含 `audio`），小题用 `materialId` 关联 —— 与阅读题共用材料完全一致；
2. **只有一道小题使用音频**：直接放在该题题干 `stem.blocks` 里。

```jsonc
"materials": [
  {
    "id": "m1",
    "title": "听力材料：对话一",
    "content": { "blocks": [
      { "kind": "audio", "uri": "D:\\audio\\listening-01.mp3", "caption": "对话一" },
      { "kind": "paragraph", "text": "听录音，回答第 1-3 题。" }
    ] }
  }
]
```

播放由桌面应用负责（系统 `mpv`，`seline_mpv` 封装），格式库只管数据（解码 / 编码 / 校验）。

### 填空题

```json
{
  "type": "fill_blank",
  "blanks": [ { "id": "1", "label": "第 1 空" }, { "id": "2", "label": "第 2 空" } ],
  "reference": {
    "text": ".cj\ncjpm.toml",      // 每行一个空（按 blanks 顺序）
    "rubric": [], "choiceIds": [], "judge": null, "explanation": ""
  }
}
```

同一空有多个可接受答案时用 `||` 分隔，如 `.cj||.CJ`。

## 2. 作答记录文件（`tsukuquiz.attempt`）

存放在 `<数据目录>/attempts/<paperId>/<attemptId>.tsq`。

```jsonc
{
  "format": "tsukuquiz.attempt",
  "version": 1,
  "id": "attempt-1700000000000",
  "paperId": "paper-20261112-001",
  "startedAt": 1700000000000,
  "submittedAt": 0,                    // 0 = 未交卷
  "status": "in_progress",             // in_progress / submitted / graded
  "currentIndex": 0,
  "elapsedMs": 0,
  "answers": [                         // 数组而不是 map：保持文件可读
    { "questionId": "q1", "kind": "choices", "values": ["B"] },
    { "questionId": "q4", "kind": "judge", "value": true },
    { "questionId": "q5", "kind": "text", "text": ".cj；cjpm.toml" }
  ],
  "flagged": ["q3"],
  "grades": [
    {
      "questionId": "q1",
      "score": 10,
      "fullScore": 10,
      "correct": true,
      "source": "auto",                // auto / ai / manual
      "feedback": "回答正确",
      "confidence": 1.0,
      "expected": "B",
      "explanation": "let 声明不可变变量……", // 交卷后才生成/展示
      "explanationSource": "ai"        // paper / ai / ""
    }
  ]
}
```

## 3. 其他约定

- 数据目录：`~/.seline-app/TsukuQuiz`（Windows 为 `%USERPROFILE%\.seline-app\TsukuQuiz`；
  可用环境变量 `TSQ_DATA_DIR` 或命令行 `--data=<dir>` 覆盖）。
- 试卷库：`<数据目录>\papers\*.tsq`。
- 设置：`<数据目录>\settings.txt`（`key=value` 每行一条）。
- `format`/`version` 不匹配时拒绝加载，错误信息带实际值与期望值。

## 4. 解析库（静态库）

格式的权威实现是独立静态库 **TsukuQuizFormat**（`C:\Project\Cangjie\TsukuQuizFormat`，
`output-type = "static"`，只依赖 std）：

```powershell
cd C:\Project\Cangjie\TsukuQuizFormat
cjpm build
cjpm test --no-progress   # json + format 共 24 例
```

在其它仓颉工程里：

```toml
[dependencies]
  TsukuQuizFormat = { path = "../TsukuQuizFormat" }
```

```cangjie
import TsukuQuizFormat.*

let paper = readPaperFile("papers/example.tsq")     // .tsq → Paper
let text = encodePaper(paper)                        // Paper → .tsq
let issues = validatePaper(paper)                    // 结构校验
let imported = decodePaperFromAiJson(reply, "AI 导入", nowMillis())
```

命令行也可直接验：
`TsukuQuiz.exe --validate=<paper.tsq>`、`--export-demo=<out.tsq>`。

## 5. 题型编码

| 编码 | 中文 |
| --- | --- |
| `single_choice` | 单选题 |
| `multiple_choice` | 多选题 |
| `true_false` | 判断题 |
| `fill_blank` | 填空题 |
| `short_answer` | 简答题 |
| `essay` | 论述题 |

难度编码：`easy` / `medium` / `hard`。
得分来源：`auto`（客观题按标准答案）/ `ai`（AI 判分）/ `manual`（人工）。

---

## 6. Web 版补充约定

- **选词填空的词库放在题目的 `options` 里**（不是材料正文）：答题页把它渲染成右栏顶部的词条，
  点击把**选项字母**填入当前空；`reference.text` 仍按行给答案，可用 `B||buffer||B)` 这类多解写法。
- **`Directions:` 开头的段落**渲染成「题目说明」卡片，与阅读原文区分（它不是题目的一部分）。
- 阅读材料每段渲染成独立的淡色框，整体在同一个大容器里。
- 题型 / 分值 / 大纲 / 材料关联规则不变；Web 版校验器 `scripts/validate-tsq.mjs` 与桌面版
  `TsukuQuizFormat.validatePaper` 同规则（error 阻断导入，warning 仅提示）。
