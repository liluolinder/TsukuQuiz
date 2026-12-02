# TsukuQuiz Web

把 TsukuQuiz（原仓颉桌面版）的题库 / 刷题 / AI 批改与解析搬到浏览器：Next.js + React + Tailwind，数据存在本地 IndexedDB，试卷沿用 `.tsq` 格式。

## 功能

- **题库**：卡片列表、导入 / 导出 `.tsq`、拖拽文件导入、删除、上次成绩与进行中进度。
- **试卷详情**：元信息、题量 / 分值 / 题型 / 难度、大纲树（带题数）、作答记录。
- **答题**：
  - 六种题型：单选、多选、判断、填空、简答、论述；
  - 材料题「左文右题」：左侧阅读原文（`Directions:` 单独成「题目说明」卡片，正文每段一个淡色框），右侧同组全部小题纵向排列；
  - 右栏顶部固定「小题题号 + 选词词库」，点题号滚到该小题，点词条把**选项字母**填入当前空；
  - 左右分栏可拖拽调宽（默认 材料 70% / 题目 30%，双击分隔条复位）；
  - 「题目导航」悬浮窗：按大纲分类列出全部题目，标出已答/已标记，点哪题跳哪题；
  - 上一题 / 下一题 / 标记 / 清空本题 / 跳到未答 / 交卷确认，作答实时落库。
- **自动判分**：客观题交卷即判（多选按集合比较；填空支持 `||` 同义答案、按空给部分分；大小写与首尾空白不敏感）。
- **解析 / 评判页**：与答题页同构 —— 左「材料 / 题目」+ 右「作答与解析」，默认各 50%（可拖拽，双击复位）。
  · 有阅读材料的题：左侧是 Directions + 分色段落卡片，点段落展开中文译文、再点收起（译文由 AI 逐段流式生成并缓存）。
  · 写作 / 翻译这类没有材料的大题：左侧放题目（题干 + Directions + 要求），右侧作答与解析。
  · 每张卡自上而下：题干 → **作答框（你的答案在上、标准答案在下）** → 反馈 → 解析（试卷自带或 AI 生成）→ AI 讲解 → 评分要点，全部默认展开。
  顶部有得分环与统计，底部上一题 / 下一题，题目导航可跨大题跳转。
- **AI 批改与解析**：主观题交卷后由配置的模型服务批改；每个大题可单独生成「本大题解析」=「解题总纲」（考什么 / 通用步骤 / 逐题入手 / 失分诊断）
  + 逐题「解题教学」（题干翻译、每个选项翻译并说明对错、定位原句 → 同义替换的推理步骤、生词与易错点，450–700 字）；
  **全程流式输出**，讲解边生成边显示在对应题目里；未配置模型时按评分要点做关键词降级判分。
- **材料标注**：答题时选中文字即弹出小工具条（也支持右键），可以高亮（绿/黄/蓝/红四色）或写批注；
  标注按字符区间存在作答记录里，刷新/切题不丢，点标记可看批注、改色或删除，解析页也会只读显示。
- **题目导航**：悬浮窗按大纲分类列出全部题目，标出已答 / 已标记，点哪题跳哪题；写作、翻译这类不编号的大题直接显示中文标签。
- **字体**：中文 HarmonyOS Sans SC、英文与数字 JetBrains Mono（本地字体 + unicode-range 按需加载）。
- **设置**（分两栏）：
  - **显示设置**：深色 / 浅色主题切换、字号档位（小 / 标准 / 大 / 特大），立即生效并记住（localStorage，首屏无闪烁）；
  - **AI 设置**：多套模型服务（OpenAI 兼容 / Anthropic）、Base URL、API Key、**一键获取模型列表**、当前模型、温度、max tokens、联通性测试。
    保存后 **密钥托管到本地服务端**（`.data/keys.json`，已 gitignore），之后的 AI 请求只带 `providerId`，浏览器请求体里不再出现明文密钥；
    旧版本存在 IndexedDB 里的明文密钥会在打开应用时自动迁移并清除。

## 快速开始

```bash
pnpm install
pnpm dev        # http://127.0.0.1:3100
pnpm build && pnpm start   # 生产模式，同样 3100
```

首次打开会在浏览器里写入三份示例试卷（`public/samples/`）：六级 2026 年 6 月第 3 套、六级阅读示例、内置计算机基础演示卷。

## AI 配置

设置页新增一个模型服务：

| 字段 | 说明 |
| --- | --- |
| 协议 | `OpenAI 兼容`（POST `/chat/completions`）或 `Anthropic`（POST `/v1/messages`） |
| Base URL | 如 `https://api.deepseek.com/v1`、`http://localhost:11434/v1`、`https://api.openai.com/v1` |
| API Key | 本地模型可留空；只存在本机浏览器，不会上传 |
| 模型 | 逗号 / 换行分隔，第一个为默认 |

密钥随每次请求发到本应用的 `/api/ai` 路由再由服务端转发（浏览器直连上游会被 CORS 拦住），服务端不落盘。

## 校验与测试

```bash
node scripts/validate-tsq.mjs public/samples/cet6-2026-06-set3.tsq   # .tsq 结构校验
node scripts/mock-ai.mjs                                            # 本地 mock 模型服务（:3210）
node scripts/verify.mjs                                             # 无头浏览器端到端验收（需先 pnpm start + mock）
```

`verify.mjs` 覆盖：题库渲染、词库填字母、段落匹配网格、自动判分、mock AI 批改、导入 `.tsq`、AI 补解析、设置页，并把截图写到 `.scratch/shots/`。

## 目录

```
src/app                   页面（/, /papers/[id], /quiz, /result, /settings, /api/ai）
src/components            外壳、通用控件、内容块、题目卡片
src/lib/types.ts          试卷 / 作答数据模型
src/lib/tsq.ts            .tsq 解析、校验（对齐 TsukuQuizFormat 规则）、序列化
src/lib/grading.ts        客观题自动判分 + 关键词降级判分
src/lib/storage.ts        IndexedDB（papers / attempts / meta）
src/lib/state.tsx         全局状态与导入导出
src/lib/ai.ts             AI 批改 / 解析提示词与调用
public/samples/           示例 .tsq
scripts/                  校验、mock 模型服务、端到端验收
docs/tsq-format.md        .tsq 文件格式（自原桌面版 FORMAT.md 迁移）
```

## 数据存放

- 试卷：IndexedDB `tsukuquiz` → `papers`（keyPath `meta.id`）
- 作答：`attempts`（含 `answers` / `grades` / `currentIndex`）
- 设置：`meta` 里的 `settings`

换浏览器或清站点数据会丢，用题库页的「导出」把试卷存成 `.tsq` 备份。

## 部署到 GitHub Pages（Actions 部署，不用 gh-pages 分支）

仓库里已经带好 `.github/workflows/deploy.yml`：push 到 `main` 后自动构建静态站点，
用 `actions/upload-pages-artifact` + `actions/deploy-pages` 直接发布，**不会创建 gh-pages 分支**。

1. 在仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**（只需一次）。
2. push 代码（或手动跑一次 `Deploy to GitHub Pages` workflow）。
3. 站点地址：`https://<用户名>.github.io/<仓库名>/`（若账号配了自定义域名，会重定向到自定义域下的同一路径）。

当前线上地址：**https://blog.linderseline.cn/TsukuQuiz/**（等价 `https://liluolinder.github.io/TsukuQuiz/`）。

本地复现静态构建：

```bash
# 静态导出没有 Node 运行时，先摘掉 /api 路由
mv src/app/api /tmp/api-backup
GITHUB_PAGES=1 NEXT_PUBLIC_STATIC=1 NEXT_PUBLIC_BASE_PATH=/TsukuQuiz pnpm build   # → out/
```

在线静态版的差异：

- 没有后端代理，所以 **AI 批改 / 本大题讲解 / 段落翻译不可用**（界面会提示，按钮禁用）；
- 题库浏览、导入/导出 .tsq、刷题、自动判分、材料高亮批注、深浅色与字号都正常；
- 试卷与作答记录仍然只存在浏览器 IndexedDB；样例卷从 `public/samples` 静态加载。
- 需要 AI 功能：本地 `pnpm dev`（或 `pnpm build && pnpm start`）。

## 字体许可

- 中文 HarmonyOS Sans SC：见 [src/fonts/HARMONYOS_SANS_LICENSE.txt](src/fonts/HARMONYOS_SANS_LICENSE.txt)
- 英文 JetBrains Mono：SIL Open Font License 1.1
