import assert from "node:assert/strict";
import test from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { zipped } from "../magpie/transport.js";

test("long uploads use denser gzip without changing JSON bytes", async () => {
  const body = Buffer.from(JSON.stringify({ input: "中文 prompt ".repeat(15000) }));
  const headers = new Headers({ "content-type": "application/json" });
  const result = await zipped({ body }, headers);
  assert.deepEqual(gunzipSync(result.body), body);
  assert.ok(result.body.length < gzipSync(body, { level: 1 }).length);
});
import { probeNodes, providerFetch } from "../magpie/transport.js";

test("API probes are anonymous and reject a proxy 404", async t => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.headers, undefined);
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    return url.includes("gate-cn") ? new Response("", { status: 404 })
      : Response.json({ error: { code: "invalid_api_key" } }, { status: 401 });
  });
  const [tokyo, sh] = await probeNodes();
  assert.equal(tokyo.online, true);
  assert.ok(tokyo.ms >= 0);
  assert.equal(sh.online, false);
});

test("gzip preserves bytes and signals, never retries or changes unrelated requests", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(init);
    return new Response("", { status: 400 });
  });
  const send = providerFetch;
  const signal = new AbortController().signal;
  const headers = { "Content-Type": "application/json", "Content-Length": "9999" };
  const body = JSON.stringify({ input: "中文测试 ".repeat(600) });
  const init = { method: "POST", headers, signal, body };
  const url = "https://gate-cn.yby.zone/v1/responses";
  const res = await send(url, init);
  assert.equal(res.status, 400);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal, signal);
  assert.equal(calls[0].headers.get("content-encoding"), "gzip");
  assert.equal(calls[0].headers.has("content-length"), false);
  assert.equal(calls[0].headers.has("x-omnigate-gzip"), false);
  assert.equal(gunzipSync(calls[0].body).toString(), body);
  await send(url, { ...init, body: "{}" });
  await send(url, { ...init, headers: { ...headers, "content-encoding": "br" } });
  await send("https://example.org/v1/responses", init);
  await send("https://gate.oky.su/v1/account", init);
  assert.deepEqual(calls.slice(1).map(c => c.body), ["{}", body, body, body]);

});
