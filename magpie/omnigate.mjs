import preset from "../presets/omnigate-models.json" with { type: "json" };

const ID = "omnigate";
const BASE = "https://gate.oky.su/v1";
const responses = "@ai-sdk/openai";
const anthropic = "@ai-sdk/anthropic";
const protocols = [responses, anthropic, "@ai-sdk/openai-compatible"];
const presets = new Map(preset.models.map(model => [model.id, model]));
const nonChat = /^(gpt-image-|whisper-|tts-|text-embedding-)|\b(rerank|embedding|asr|tts)\b/i;

function modelRow(id) {
  const model = presets.get(id);
  const isClaude = model ? preset.routes[model.route].api === "anthropic-messages" : /^claude-/i.test(id);
  const npm = isClaude ? anthropic : responses;
  const row = {
    id,
    name: model?.name ?? id,
    api: { id, url: BASE, npm },
    provider: { npm },
    also: protocols.filter(other => other !== npm),
    tool_call: true,
  };
  if (!model) return row;

  const levels = Object.keys(model.reasoningEfforts ?? {});
  return {
    ...row,
    attachment: model.input.includes("image"),
    modalities: { input: model.input, output: ["text"] },
    limit: { context: model.contextWindow, output: model.maxTokens },
    reasoning: levels.length > 0,
    variants: Object.fromEntries(levels.map(level => [level, { reasoningEffort: level }])),
  };
}

async function read(path, key, signal) {
  const timeout = AbortSignal.timeout(10000);
  const response = await fetch(BASE + path, {
    headers: { Authorization: "Bearer " + key, Accept: "application/json" },
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const error = new Error("OmniGate " + path + " HTTP " + response.status);
    if (response.status === 401) error.signIn = "expired";
    throw error;
  }
  return response.json();
}

function windowOf(name, spent, cap, unit, resetsAt) {
  const amount = Number(spent);
  const limit = Number(cap);
  if (spent == null || !Number.isFinite(amount) || !Number.isFinite(limit) || limit <= 0) {
    return null;
  }
  // These independent limits are informational. OmniGate decides whether
  // another plan, a private channel or the wallet can cover a given call.
  return { name, amount, limit, unit, used: 100 * amount / limit, resetsAt, aside: true };
}

function accountUsage(account) {
  const { wallet, key, subscriptions } = account;
  const currency = wallet.currency;
  const windows = [];
  const plans = [];
  for (const sub of subscriptions ?? []) {
    if (sub.status !== "active") continue;
    const name = sub.plan.name;
    plans.push(name);
    for (const rule of sub.rules ?? []) {
      const label = rule.label || rule.window?.duration || rule.id;
      const unit = rule.meter === "charge" ? currency : rule.meterUnit || rule.meter;
      const window = windowOf(name + " · " + label, rule.used, rule.limit, unit, rule.resetsAt);
      if (!window) continue;
      window.models = rule.models?.length ? rule.models : sub.models;
      windows.push(window);
    }
  }
  const { group, usage } = account.limits ?? {};
  if (group && usage) {
    const { day, month } = usage.resetsAt ?? {};
    windows.push(
      windowOf("用户组 · 每日请求", usage.rpdUsed, group.rpd, "次", day),
      windowOf("用户组 · 每日消费", usage.dailySpent, group.dailySpend, currency, day),
      windowOf("用户组 · 每月消费", usage.monthlySpent, group.monthlySpend, currency, month),
    );
  }
  if (key?.spendLimit) {
    const labels = { day: "每日", week: "每周", month: "每月", total: "总额" };
    const label = labels[key.spendLimit.window] ?? key.spendLimit.window;
    const window = windowOf("API Key · " + label, key.spent, key.spendLimit.amount, currency, key.resetsAt);
    if (window) windows.push(window);
  }
  return {
    user: account.user?.displayName,
    plan: plans.join(" / ") || "OmniGate",
    balance: wallet.available + " " + currency,
    windows: windows.filter(Boolean),
  };
}

export const OmniGatePlugin = async () => ({
  async config(config) {
    config.provider ??= {};
    config.provider[ID] = {
      name: "OmniGate",
      website: "https://gate.oky.su",
      api: BASE,
      npm: responses,
      models: Object.fromEntries(preset.models.map(({ id }) => [id, modelRow(id)])),
    };
  },
  provider: {
    id: ID,
    async models(provider, { auth, signal } = {}) {
      if (!auth?.key) return provider.models;
      const { data } = await read("/models", auth.key, signal);
      if (!Array.isArray(data)) throw new Error("OmniGate 模型列表格式异常");
      const rows = data.filter(row => typeof row?.id === "string" && row.id && !nonChat.test(row.id));
      return Object.fromEntries(rows.map(({ id }) => [id, modelRow(id)]));
    },
  },
  auth: {
    provider: ID,
    methods: [{ type: "api", label: "OmniGate API Key" }],
    async loader(getAuth) {
      const auth = await getAuth();
      return auth?.key ? { baseURL: BASE, apiKey: auth.key } : {};
    },
    async usage(getAuth, provider, { signal } = {}) {
      const auth = await getAuth();
      if (!auth?.key) return {};
      try {
        return accountUsage(await read("/account", auth.key, signal));
      } catch (err) {
        if (signal?.aborted) throw err;
        return {
          error: err.signIn ? "OmniGate API Key 无效或已过期" : "OmniGate 额度查询失败，请稍后重试",
          ...(err.signIn && { signIn: err.signIn }),
        };
      }
    },
  },
});
