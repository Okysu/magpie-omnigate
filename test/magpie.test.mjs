import { providerFetch } from "../magpie/transport.js";
import assert from "node:assert/strict";
import test from "node:test";
import { OmniGatePlugin } from "../magpie/omnigate.mjs";

const auth = { type: "api", key: "fake-omnigate-key" };
const getAuth = async () => auth;

test("Shanghai selection applies to discovery, model rows and the auth loader", async t => {
  const plugin = await OmniGatePlugin({ magpie: { option: (id, key) => id === "omnigate" && key === "shanghai" } });
  const cfg = {};
  await plugin.config(cfg);
  const provider = cfg.provider.omnigate;
  const base = "https://gate-cn.yby.zone/v1";
  assert.equal(provider.api, base);
  assert.deepEqual(await plugin.auth.loader(getAuth), { baseURL: base, apiKey: auth.key });
  t.mock.method(globalThis, "fetch", async url => {
    assert.equal(url, base + "/models");
    return Response.json({ data: [{id: "claude-sonnet-5-5"}] });
  });
  assert.equal((await plugin.provider.models(provider, { auth }))["claude-sonnet-5-5"].api.url, base);
});

test("Magpie uses one key and only the models supplied by the gateway", async t => {
  const plugin = await OmniGatePlugin();
  const cfg = {};
  await plugin.config(cfg);
  const provider = cfg.provider.omnigate;
  assert.equal(plugin.auth.provider, "omnigate");
  assert.equal(plugin.provider.id, "omnigate");
  assert.equal(plugin.auth.methods[0].type, "api");
  assert.deepEqual(await plugin.auth.loader(getAuth), {
    baseURL: "https://gate.oky.su/v1", apiKey: auth.key, fetch: providerFetch,
  });
  assert.equal((await plugin.provider.models(provider)), provider.models);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://gate.oky.su/v1/models");
    assert.equal(init.headers.Authorization, "Bearer " + auth.key);
    assert.equal(init.redirect, "error");
    return Response.json({ data: [
      { id: "gpt-6.2-astra" }, { id: "claude-sonnet-5-5" },
      { id: "gpt-image-2" }, { id: "new-model" }, { id: "rerank-v2" },
    ] });
  });
  const models = await plugin.provider.models(provider, { auth });
  assert.deepEqual(Object.keys(models), ["gpt-6.2-astra", "claude-sonnet-5-5", "new-model"]);
  const gpt = models["gpt-6.2-astra"];
  assert.equal(gpt.api.npm, "@ai-sdk/openai");
  assert.ok(gpt.variants.max);
  const claude = models["claude-sonnet-5-5"];
  assert.equal(claude.api.npm, "@ai-sdk/anthropic");
  assert.equal(claude.limit.context, 1000000);
  assert.ok(claude.attachment);
});

test("usage keeps independent windows, units, reset times and available balance", async t => {
  const plugin = await OmniGatePlugin();
  const reset = "2026-12-14T00:00:00Z";
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/models")) {
      assert.equal(init.headers?.Authorization, undefined);
      return Response.json({ error: { code: "invalid_api_key" } }, { status: 401 });
    }
    assert.equal(url, "https://gate.oky.su/v1/account");
    assert.equal(init.headers.Authorization, "Bearer " + auth.key);
    return Response.json({
      wallet: { balance: "10", available: "8.75", currency: "USD" },
      user: { displayName: "Demo" },
      subscriptions: [
        { status: "active", plan: { name: "River" }, models: ["ds"], rules: [
          { label: "5 小时", limit: "4", used: "1", meter: "charge", resetsAt: reset },
          { label: "7 天", limit: "10", used: "10", meter: "charge" },
        ] },
        { status: "active", plan: { name: "Plus" }, rules: [
          { label: "总量", meter: "requests", limit: "100", used: "0" },
        ] },
        { status: "expired", plan: { name: "Old" } },
      ],
      key: { spendLimit: { amount: "5", window: "week" }, spent: "2" },
      limits: { group: { dailySpend: "10" }, usage: { dailySpent: "3" } },
    });
  });
  const usage = await plugin.auth.usage(getAuth);
  assert.equal(usage.user, "Demo");
  assert.equal(usage.balance, "8.75 USD");
  assert.match(usage.plan, /^River \/ Plus \| ● 东京 \d+ ms · 上海 \d+ ms$/);
  assert.deepEqual(usage.windows.map(w => w.used), [25, 100, 0, 30, 40]);
  assert.equal(usage.windows[0].resetsAt, reset);
  assert.equal(usage.windows[1].aside, true);
  assert.equal(usage.windows[2].unit, "requests");
});

test("a quota outage does not invalidate a key or prevent loading the provider", async t => {
  const plugin = await OmniGatePlugin();
  const mock = t.mock.method(globalThis, "fetch", async () => new Response(auth.key, { status: 503 }));
  const failure = await plugin.auth.usage(getAuth);
  assert.ok(failure.error);
  assert.ok(!failure.error.includes(auth.key));
  assert.equal(failure.signIn, undefined);
  assert.equal((await plugin.auth.loader(getAuth)).apiKey, auth.key);
  mock.mock.mockImplementation(async () => new Response("", { status: 401 }));
  assert.equal((await plugin.auth.usage(getAuth)).signIn, "expired");
});
