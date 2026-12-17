import { gzip } from "node:zlib";
import { promisify } from "node:util";

const compress = promisify(gzip);
export const nodes = [
  { id: "master", name: "东京", base: "https://gate.oky.su/v1" },
  { id: "shanghai-01", name: "上海", base: "https://gate-cn.yby.zone/v1" },
];

// Check the actual API path without sending a key. /healthz alone can be
// reachable even when the reverse proxy hasn't exposed /v1 yet.
export async function probeNodes(signal) {
  return Promise.all(nodes.map(async ({ id, name, base }) => {
    const start = performance.now();
    const timeout = AbortSignal.timeout(4500);
    try {
      const res = await fetch(base + "/models", {
        redirect: "error", credentials: "omit", cache: "no-store",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const online = res.status === 401 && (await res.json()).error?.code === "invalid_api_key";
      if (res.status !== 401) await res.body?.cancel();
      if (online) return { id, name, online, ms: Math.round(performance.now() - start) };
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    return { id, name, online: false, ms: null };
  }));
}

export function inferenceURL(input) {
  const value = typeof input === "string" ? input : input?.url ?? input?.href;
  if (!value?.startsWith("https://")) return false;
  const url = new URL(value);
  return nodes.some(n => new URL(n.base).origin === url.origin)
    && /^\/v1\/(responses|messages|chat\/completions)$/.test(url.pathname);
}

export async function zipped(init, headers) {
  const body = init.body;
  if (!/^application\/json\b/i.test(headers.get("content-type") ?? "")
      || ["content-encoding", "content-md5", "digest", "content-digest", "signature"].some(h => headers.has(h))
      || !(typeof body === "string" || body instanceof Uint8Array)) return init;
  const bytes = typeof body === "string" ? Buffer.from(body) : body;
  if (bytes.length < 1024) return init;
  // Spend a few extra milliseconds on typical long prompts. Keep very
  // large attachments on the fast path to limit worker-pool contention.
  const level = bytes.length >= 64 * 1024 && bytes.length <= 2 * 1024 * 1024 ? 5 : 1;
  const data = await compress(bytes, { level });
  if (data.length >= bytes.length) return init;
  headers.delete("content-length");
  headers.set("content-encoding", "gzip");
  return { ...init, headers, body: data };
}

export async function providerFetch(input, init) {
  if (!inferenceURL(input) || init?.method?.toUpperCase() !== "POST")
    return fetch(input, init);
  return fetch(input, await zipped(init, new Headers(init.headers)));
}
