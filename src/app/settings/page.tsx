"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Divider, Field, inputClass } from "@/components/ui";
import { activeTarget, testConnection } from "@/lib/ai";
import { useStore } from "@/lib/state";
import type { ModelProfile, Settings } from "@/lib/storage";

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

export default function SettingsPage() {
  const { settings, updateSettings, ready } = useStore();
  const [draft, setDraft] = useState<Settings>(settings);
  const [editingId, setEditingId] = useState<string>(settings.providers[0]?.id ?? "");
  const [modelsText, setModelsText] = useState<string>((settings.providers[0]?.models ?? []).join(", "));
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saved, setSaved] = useState(false);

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
    await updateSettings(draft);
    setSaved(true);
    setTestResult(null);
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
      setTestResult({
        ok: false,
        message: failure instanceof Error ? failure.message : String(failure),
      });
    } finally {
      setTesting(false);
    }
  };

  const activeProvider = draft.providers.find((provider) => provider.id === draft.activeProviderId);

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-7 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-body">设置</h1>
          <p className="mt-1 text-[13px] text-faint">
            模型服务只用于「AI 批改主观题」与「AI 解析」；密钥保存在本机浏览器，不会上传到别处。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {saved ? <span className="text-[12px] text-accent">已保存</span> : null}
          <Button kind="primary" onClick={() => void save()}>
            保存设置
          </Button>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <aside className="card flex flex-col gap-2 p-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-[12px] font-medium text-muted">模型服务</span>
            <Button size="sm" kind="ghost" onClick={addProvider}>
              + 添加
            </Button>
          </div>
          {draft.providers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-[12px] text-faint">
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
                      : "border-line bg-white/3 hover:border-line-strong hover:bg-white/6"
                  }`}
                >
                  <span className="flex w-full items-center gap-1.5 text-[12.5px] text-body">
                    <span className="truncate">{provider.displayName || provider.id}</span>
                    {isCurrent ? <Badge tone="accent">当前</Badge> : null}
                  </span>
                  <span className="w-full truncate text-[10.5px] text-faint">
                    {provider.protocol === "anthropic" ? "Anthropic" : "OpenAI 兼容"} ·{" "}
                    {provider.models[0] ?? "未配置模型"}
                  </span>
                </button>
              );
            })
          )}
          <Divider className="my-1" />
          <div className="px-1 text-[11px] text-faint">
            <div className="flex items-center justify-between">
              <span>AI 批改与解析</span>
              <button
                type="button"
                onClick={() => {
                  setDraft((current) => ({ ...current, aiEnabled: !current.aiEnabled }));
                  setSaved(false);
                }}
                className={`relative h-5 w-9 rounded-full transition ${
                  draft.aiEnabled ? "bg-accent/80" : "bg-white/15"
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
              <p className="text-[13px] text-muted">先添加一个模型服务，再填写 Base URL、密钥与模型名。</p>
              <Button kind="primary" onClick={addProvider}>
                添加模型服务
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-[14px] font-medium text-body">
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
                <Field label="API Key" hint="本机模型可留空">
                  <input
                    className={inputClass}
                    type="password"
                    value={editing.apiKey}
                    onChange={(event) => patchProvider({ apiKey: event.target.value })}
                    placeholder="sk-..."
                  />
                </Field>
              </div>

              <Field label="模型列表" hint="多个模型用逗号或换行分隔，第一个会作为默认">
                <textarea
                  className={`${inputClass} h-20 resize-y font-mono`}
                  value={modelsText}
                  onChange={(event) => applyModels(event.target.value)}
                  placeholder="deepseek-chat, deepseek-reasoner"
                />
              </Field>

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
                <Button kind="secondary" onClick={() => void runTest()} disabled={testing}>
                  {testing ? "测试中…" : "测试连接"}
                </Button>
                {testResult ? (
                  <span className={`text-[12px] ${testResult.ok ? "text-accent" : "text-danger"}`}>
                    {testResult.message}
                  </span>
                ) : (
                  <span className="text-[11px] text-faint">
                    测试会用当前设置的 Base URL / 密钥 / 模型发一句最短请求。
                  </span>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <section className="card flex flex-col gap-2 p-5 text-[12px] leading-relaxed text-faint">
        <div className="text-[13px] font-medium text-muted">说明</div>
        <p>· 客观题（单选/多选/判断/填空）在交卷时本地自动判分，不依赖网络。</p>
        <p>· 主观题（简答/论述/翻译）在结果页用配置的模型批改；未配置时按评分要点做关键词降级判分。</p>
        <p>· 解析优先用试卷自带的；没有解析的客观题可以让 AI 补写。</p>
        <p>· 试卷与作答记录保存在浏览器 IndexedDB；换浏览器/清缓存会丢，可用题库页的「导出」备份 .tsq。</p>
      </section>
    </div>
  );
}
