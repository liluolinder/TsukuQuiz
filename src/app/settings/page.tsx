"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Divider, Field, inputClass } from "@/components/ui";
import { AI_AVAILABLE, activeTarget, testConnection } from "@/lib/ai";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useStore } from "@/lib/state";
import type { ModelProfile, Settings } from "@/lib/storage";
import {
  DEFAULT_FONT,
  DEFAULT_THEME,
  FONT_LABEL,
  THEME_LABEL,
  applyFontScale,
  applyTheme,
  readFontScale,
  readTheme,
  type FontScale,
  type ThemeMode,
} from "@/lib/ui-prefs";

function emptyProvider(): ModelProfile {
  return {
    id: `provider-${Date.now().toString(36)}`,
    displayName: "新模型服务",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    models: [],
  };
}

const TABS = [
  { id: "display", label: "显示设置" },
  { id: "ai", label: "AI 设置" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function SettingsPage() {
  const { settings, updateSettings, ready } = useStore();
  const [tab, setTab] = useState<TabId>("display");

  /* ---------- 显示 ---------- */
  const [theme, setTheme] = useState<ThemeMode>(DEFAULT_THEME);
  const [fontScale, setFontScale] = useState<FontScale>(DEFAULT_FONT);

  useEffect(() => {
    setTheme(readTheme());
    setFontScale(readFontScale());
  }, []);

  const pickTheme = (next: ThemeMode) => {
    setTheme(next);
    applyTheme(next);
  };

  const pickFont = (next: FontScale) => {
    setFontScale(next);
    applyFontScale(next);
  };

  /* ---------- AI ---------- */
  const [draft, setDraft] = useState<Settings>(settings);
  const [editingId, setEditingId] = useState<string>(settings.providers[0]?.id ?? "");
  const [modelsText, setModelsText] = useState<string>((settings.providers[0]?.models ?? []).join(", "));
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelFetch, setModelFetch] = useState<{ ok: boolean; message: string } | null>(null);
  const [hostedIds, setHostedIds] = useState<string[]>([]);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!AI_AVAILABLE) return;
    fetch("/api/keys")
      .then((response) => response.json())
      .then((payload: { ids?: string[] }) => setHostedIds(payload.ids ?? []))
      .catch(() => setHostedIds([]));
  }, []);

  useEffect(() => {
    if (!ready) return;
    setDraft(settings);
    setEditingId((current) => current || settings.providers[0]?.id || "");
  }, [ready, settings]);

  const editing = useMemo(
    () => draft.providers.find((provider) => provider.id === editingId) ?? null,
    [draft.providers, editingId],
  );

  useEffect(() => {
    setModelsText((editing?.models ?? []).join(", "));
    setTestResult(null);
  }, [editingId, editing?.models]);

  const patchProvider = (patch: Partial<ModelProfile>) => {
    if (!editing) return;
    setDraft((current) => ({
      ...current,
      providers: current.providers.map((provider) =>
        provider.id === editing.id ? { ...provider, ...patch } : provider,
      ),
    }));
    setSaved(false);
  };

  const applyModels = (text: string) => {
    setModelsText(text);
    const models = text
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    patchProvider({ models });
  };

  const addProvider = () => {
    const provider = emptyProvider();
    setDraft((current) => ({
      ...current,
      providers: [...current.providers, provider],
      activeProviderId: current.activeProviderId || provider.id,
    }));
    setEditingId(provider.id);
    setSaved(false);
  };

  const removeProvider = (id: string) => {
    void fetch("/api/keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ providerId: id, apiKey: "" }),
    }).then(() => setHostedIds((current) => current.filter((item) => item !== id)));
    setDraft((current) => {
      const providers = current.providers.filter((provider) => provider.id !== id);
      return {
        ...current,
        providers,
        activeProviderId:
          current.activeProviderId === id ? (providers[0]?.id ?? "") : current.activeProviderId,
        activeModel: current.activeProviderId === id ? (providers[0]?.models[0] ?? "") : current.activeModel,
      };
    });
    setEditingId((current) => (current === id ? "" : current));
    setSaved(false);
  };

  const save = async () => {
    // 密钥托管到本地服务端（.data/keys.json），前端设置里不再保留明文
    const providers: ModelProfile[] = [];
    for (const provider of draft.providers) {
      const typed = AI_AVAILABLE ? provider.apiKey.trim() : "";
      if (typed) {
        const response = await fetch("/api/keys", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ providerId: provider.id, apiKey: typed }),
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          const detail = `保存密钥失败：${payload.error ?? response.status}`;
          setTestResult({ ok: false, message: detail });
          notifyError(detail);
          return;
        }
      }
      providers.push({ ...provider, apiKey: "" });
    }
    const next = { ...draft, providers };
    setDraft(next);
    await updateSettings(next);
    const ids = await fetch("/api/keys")
      .then((response) => response.json())
      .then((payload: { ids?: string[] }) => payload.ids ?? [])
      .catch(() => []);
    setHostedIds(ids);
    setSaved(true);
    setTestResult(null);
    notifySuccess("设置已保存（密钥已托管到本地服务端）");
  };

  /* 一键获取模型：读服务的 /models（或 /v1/models），把 id 填进模型列表 */
  const fetchModels = async () => {
    if (!editing) return;
    if (!editing.baseUrl.trim()) {
      setModelFetch({ ok: false, message: "先填 Base URL" });
      return;
    }
    setFetchingModels(true);
    setModelFetch(null);
    try {
      const response = await fetch("/api/models", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocol: editing.protocol,
          baseUrl: editing.baseUrl,
          apiKey: editing.apiKey,
          providerId: editing.id,
        }),
      });
      const payload = (await response.json()) as { models?: string[]; error?: string };
      if (!response.ok || payload.error) throw new Error(payload.error || `返回 ${response.status}`);
      const models = payload.models ?? [];
      if (models.length === 0) throw new Error("服务没有返回任何模型");
      patchProvider({ models });
      setModelsText(models.join(", "));
      setDraft((current) => ({
        ...current,
        activeModel:
          current.activeModel && models.includes(current.activeModel)
            ? current.activeModel
            : models[0],
      }));
      setModelFetch({ ok: true, message: `已获取 ${models.length} 个模型，记着点右上角「保存设置」` });
      setSaved(false);
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : String(failure);
      setModelFetch({ ok: false, message: detail });
      notifyError(`获取模型失败\n${detail}`);
    } finally {
      setFetchingModels(false);
    }
  };

  const runTest = async () => {
    const target = activeTarget(draft);
    if (!target) {
      setTestResult({ ok: false, message: "先启用 AI 并选好模型服务与模型" });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const reply = await testConnection(draft, target);
      setTestResult({ ok: true, message: `连通成功，模型回复：${reply.slice(0, 60)}` });
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : String(failure);
      setTestResult({ ok: false, message: detail });
      notifyError(`连接测试失败\n${detail}`);
    } finally {
      setTesting(false);
    }
  };

  const activeProvider = draft.providers.find((provider) => provider.id === draft.activeProviderId);

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-7 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[calc(22px*var(--fs))] font-semibold tracking-tight text-body">设置</h1>
          <p className="mt-1 text-[calc(13px*var(--fs))] text-faint">
            显示偏好只影响本机浏览器；AI 模型服务只用于「批改主观题」与「本大题解析」，密钥保存在本地。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl border border-line bg-surface-1 p-1">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-lg px-3 py-1.5 text-[calc(12.5px*var(--fs))] transition ${
                  tab === item.id
                    ? "bg-accent/15 text-accent"
                    : "text-muted hover:bg-surface-2 hover:text-body"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          {tab === "ai" ? (
            <>
              {saved ? <span className="text-[calc(12px*var(--fs))] text-accent">已保存</span> : null}
              <Button kind="primary" onClick={() => void save()}>
                保存设置
              </Button>
            </>
          ) : null}
        </div>
      </header>

      {tab === "display" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card flex flex-col gap-4 p-5">
            <div>
              <h2 className="text-[calc(14px*var(--fs))] font-medium text-body">主题</h2>
              <p className="mt-1 text-[calc(12px*var(--fs))] text-faint">
                深色适合长时间刷题；浅色在强光下更清楚。切换立即生效并记住。
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(["dark", "light"] as ThemeMode[]).map((mode) => {
                const active = theme === mode;
                const dark = mode === "dark";
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => pickTheme(mode)}
                    className={`flex flex-col gap-2 rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-accent/50 bg-accent/10"
                        : "border-line bg-surface-1 hover:border-line-strong hover:bg-surface-2"
                    }`}
                  >
                    <div
                      className="flex h-20 flex-col gap-1.5 rounded-lg border p-2"
                      style={{
                        borderColor: active ? "var(--accent)" : "var(--line)",
                        background: dark ? "#0e1413" : "#ffffff",
                      }}
                    >
                      <span
                        className="h-2 w-10 rounded-full"
                        style={{ background: dark ? "#7ee2a8" : "#0e9a61" }}
                      />
                      <span
                        className="h-1.5 w-16 rounded-full"
                        style={{ background: dark ? "rgba(255,255,255,.22)" : "rgba(9,38,26,.18)" }}
                      />
                      <span
                        className="h-1.5 w-12 rounded-full"
                        style={{ background: dark ? "rgba(255,255,255,.14)" : "rgba(9,38,26,.12)" }}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[calc(12.5px*var(--fs))] text-body">{THEME_LABEL[mode]}</span>
                      {active ? <Badge tone="accent">当前</Badge> : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card flex flex-col gap-4 p-5">
            <div>
              <h2 className="text-[calc(14px*var(--fs))] font-medium text-body">字号</h2>
              <p className="mt-1 text-[calc(12px*var(--fs))] text-faint">
                整体缩放界面文字（题干、解析、选项都会跟着变），排版不变形。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["sm", "md", "lg", "xl"] as FontScale[]).map((scale) => {
                const active = fontScale === scale;
                return (
                  <button
                    key={scale}
                    type="button"
                    onClick={() => pickFont(scale)}
                    className={`rounded-xl border px-3 py-2 text-[calc(12.5px*var(--fs))] transition ${
                      active
                        ? "border-accent/50 bg-accent/15 text-accent"
                        : "border-line bg-surface-1 text-muted hover:border-line-strong hover:text-body"
                    }`}
                  >
                    {FONT_LABEL[scale]}
                  </button>
                );
              })}
            </div>
            <div className="rounded-xl border border-line bg-surface-1 px-3.5 py-3">
              <div className="text-[calc(11px*var(--fs))] text-faint">预览</div>
              <p className="mt-1.5 text-[calc(14px*var(--fs))] leading-[1.8] text-body/90">
                Personal space may also reflect interpersonal attraction. 无人机可精准识别农作物病虫害。
              </p>
              <p className="mt-1 text-[calc(12px*var(--fs))] text-muted">
                当前：{FONT_LABEL[fontScale]}（{THEME_LABEL[theme]}）
              </p>
            </div>
          </section>

          <section className="card p-5 text-[calc(12px*var(--fs))] leading-relaxed text-faint lg:col-span-2">
            <div className="text-[calc(13px*var(--fs))] font-medium text-muted">说明</div>
            <p className="mt-1">· 偏好存在本机浏览器（localStorage），换设备需要重新设置。</p>
            <p>· 字体：中文 HarmonyOS Sans SC，英文与数字 JetBrains Mono。</p>
            <p>· 想恢复默认：主题选「深色」、字号选「标准」即可。</p>
          </section>
        </div>
      ) : (
        <>
          {!AI_AVAILABLE ? (
            <div className="rounded-xl border border-warning/35 bg-warning/10 px-4 py-3 text-[calc(12.5px*var(--fs))] leading-relaxed text-warning">
              当前是<strong>在线静态版</strong>（GitHub Pages）：没有后端代理，AI 批改 / 本大题讲解 / 段落翻译都不可用，
              下方的服务配置只会在本地运行时生效。需要 AI 功能请在本地 `pnpm dev` 运行。
              浏览题库、刷题、自动判分、材料高亮批注、深浅色和字号都正常。
            </div>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
            <aside className="card flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-[calc(12px*var(--fs))] font-medium text-muted">模型服务</span>
                <Button size="sm" kind="ghost" onClick={addProvider}>
                  + 添加
                </Button>
              </div>
              {draft.providers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-[calc(12px*var(--fs))] text-faint">
                  还没有配置模型服务
                </div>
              ) : (
                draft.providers.map((provider) => {
                  const active = provider.id === editingId;
                  const isCurrent = provider.id === draft.activeProviderId;
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      onClick={() => setEditingId(provider.id)}
                      className={`flex flex-col items-start gap-1 rounded-lg border px-3 py-2 text-left transition ${
                        active
                          ? "border-accent/40 bg-accent/10"
                          : "border-line bg-surface-1 hover:border-line-strong hover:bg-surface-2"
                      }`}
                    >
                      <span className="flex w-full items-center gap-1.5 text-[calc(12.5px*var(--fs))] text-body">
                        <span className="truncate">{provider.displayName || provider.id}</span>
                        {isCurrent ? <Badge tone="accent">当前</Badge> : null}
                        {!hostedIds.includes(provider.id) &&
                        !provider.apiKey.trim() &&
                        !/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?/i.test(
                          provider.baseUrl,
                        ) ? (
                          <Badge tone="danger">缺密钥</Badge>
                        ) : null}
                      </span>
                      <span className="w-full truncate text-[calc(10.5px*var(--fs))] text-faint">
                        {provider.protocol === "anthropic" ? "Anthropic" : "OpenAI 兼容"} ·{" "}
                        {provider.models[0] ?? "未配置模型"}
                      </span>
                    </button>
                  );
                })
              )}
              <Divider className="my-1" />
              <div className="px-1 text-[calc(11px*var(--fs))] text-faint">
                <div className="flex items-center justify-between">
                  <span>AI 批改与解析</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((current) => ({ ...current, aiEnabled: !current.aiEnabled }));
                      setSaved(false);
                    }}
                    className={`relative h-5 w-9 rounded-full transition ${
                      draft.aiEnabled ? "bg-accent/80" : "bg-surface-2"
                    }`}
                    title={draft.aiEnabled ? "已启用" : "已关闭"}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${
                        draft.aiEnabled ? "left-[18px]" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>
              </div>
            </aside>

            <section className="card flex flex-col gap-4 p-5">
              {!editing ? (
                <div className="flex flex-col items-start gap-3">
                  <p className="text-[calc(13px*var(--fs))] text-muted">
                    先添加一个模型服务，再填写 Base URL、密钥与模型名。
                  </p>
                  <Button kind="primary" onClick={addProvider}>
                    添加模型服务
                  </Button>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[calc(14px*var(--fs))] font-medium text-body">
                        {editing.displayName || "未命名服务"}
                      </h2>
                      {draft.activeProviderId === editing.id ? <Badge tone="accent">当前使用</Badge> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        kind="ghost"
                        onClick={() => {
                          setDraft((current) => ({ ...current, activeProviderId: editing.id }));
                          setSaved(false);
                        }}
                      >
                        设为当前
                      </Button>
                      <Button size="sm" kind="danger" onClick={() => removeProvider(editing.id)}>
                        删除
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="服务名称">
                      <input
                        className={inputClass}
                        value={editing.displayName}
                        onChange={(event) => patchProvider({ displayName: event.target.value })}
                        placeholder="例如 DeepSeek / 自建网关"
                      />
                    </Field>
                    <Field label="协议">
                      <select
                        className={inputClass}
                        value={editing.protocol}
                        onChange={(event) =>
                          patchProvider({ protocol: event.target.value as ModelProfile["protocol"] })
                        }
                      >
                        <option value="openai">OpenAI 兼容（/chat/completions）</option>
                        <option value="anthropic">Anthropic（/v1/messages）</option>
                      </select>
                    </Field>
                    <Field label="Base URL" hint="例如 https://api.deepseek.com/v1 或 http://localhost:11434/v1">
                      <input
                        className={inputClass}
                        value={editing.baseUrl}
                        onChange={(event) => patchProvider({ baseUrl: event.target.value })}
                        placeholder="https://api.example.com/v1"
                      />
                    </Field>
                    <Field
                      label="API Key"
                      hint={
                        hostedIds.includes(editing.id)
                          ? "已托管到本地服务端（.data/keys.json）；留空沿用，重新填写可覆盖"
                          : "保存后托管到本地服务端，不再随每次 AI 请求发送；本机模型可留空"
                      }
                    >
                      <input
                        className={inputClass}
                        type="password"
                        value={editing.apiKey}
                        onChange={(event) => patchProvider({ apiKey: event.target.value })}
                        placeholder={hostedIds.includes(editing.id) ? "已托管（留空则沿用）" : "sk-..."}
                      />
                    </Field>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[calc(12px*var(--fs))] text-muted">模型列表</span>
                      <div className="flex items-center gap-2">
                        {modelFetch ? (
                          <span
                            className={`text-[calc(11px*var(--fs))] ${
                              modelFetch.ok ? "text-accent" : "text-danger"
                            }`}
                          >
                            {modelFetch.message}
                          </span>
                        ) : null}
                        <Button
                          size="sm"
                          kind="secondary"
                          onClick={() => void fetchModels()}
                          disabled={fetchingModels || !AI_AVAILABLE}
                        >
                          {fetchingModels ? "获取中…" : "一键获取模型"}
                        </Button>
                      </div>
                    </div>
                    <textarea
                      className={`${inputClass} h-20 resize-y font-mono`}
                      value={modelsText}
                      onChange={(event) => applyModels(event.target.value)}
                      placeholder="deepseek-chat, deepseek-reasoner（也可以点右上角一键获取）"
                    />
                    <span className="text-[calc(11px*var(--fs))] text-faint">
                      多个模型用逗号或换行分隔，第一个会作为默认；一键获取会读取服务端 /models 列表。
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="当前模型">
                      <select
                        className={inputClass}
                        value={draft.activeModel}
                        onChange={(event) => {
                          setDraft((current) => ({ ...current, activeModel: event.target.value }));
                          setSaved(false);
                        }}
                      >
                        <option value="">（默认第一个）</option>
                        {(activeProvider?.models ?? []).map((model) => (
                          <option key={model} value={model}>
                            {model}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="温度" hint="批改建议 0.1–0.3">
                      <input
                        className={inputClass}
                        type="number"
                        step="0.1"
                        min="0"
                        max="2"
                        value={draft.temperature}
                        onChange={(event) => {
                          setDraft((current) => ({ ...current, temperature: Number(event.target.value) }));
                          setSaved(false);
                        }}
                      />
                    </Field>
                    <Field label="最大输出 tokens">
                      <input
                        className={inputClass}
                        type="number"
                        min="256"
                        step="128"
                        value={draft.maxTokens}
                        onChange={(event) => {
                          setDraft((current) => ({ ...current, maxTokens: Number(event.target.value) }));
                          setSaved(false);
                        }}
                      />
                    </Field>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button kind="secondary" onClick={() => void runTest()} disabled={testing || !AI_AVAILABLE}>
                      {testing ? "测试中…" : "测试连接"}
                    </Button>
                    {testResult ? (
                      <span
                        className={`text-[calc(12px*var(--fs))] ${testResult.ok ? "text-accent" : "text-danger"}`}
                      >
                        {testResult.message}
                      </span>
                    ) : (
                      <span className="text-[calc(11px*var(--fs))] text-faint">
                        测试会用当前设置的 Base URL / 密钥 / 模型发一句最短请求。
                      </span>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>

          <section className="card flex flex-col gap-2 p-5 text-[calc(12px*var(--fs))] leading-relaxed text-faint">
            <div className="text-[calc(13px*var(--fs))] font-medium text-muted">说明</div>
            <p>· 客观题（单选/多选/判断/填空）在交卷时本地自动判分，不依赖网络。</p>
            <p>· 主观题（简答/论述/翻译）在结果页用配置的模型批改；未配置时按评分要点做关键词降级判分。</p>
            <p>· 结果页每个大题旁有「本大题解析」：整块总评 + 这一大题逐题分析。</p>
            <p>· 试卷与作答记录保存在浏览器 IndexedDB；换浏览器/清缓存会丢，可用题库页「导出」备份 .tsq。</p>
          </section>
        </>
      )}
    </div>
  );
}
