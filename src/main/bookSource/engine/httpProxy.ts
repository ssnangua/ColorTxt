import type { Agent as NodeHttpAgent } from "node:http";
import {
  Agent,
  Dispatcher,
  ProxyAgent,
  fetch as undiciFetch,
  setGlobalDispatcher,
} from "undici";
import { HttpsProxyAgent } from "https-proxy-agent";
import {
  SocksProxyAgent,
  type SocksProxyAgentOptions,
} from "socks-proxy-agent";

export type ParsedProxy = {
  uri: string;
  type: "http" | "socks";
};

const PROXY_RE =
  /^(http|socks4|socks5):\/\/([^:@/]+):(\d{2,5})(?:@([^@]*)@([^@]*))?$/i;

/** 对齐 Legado SSLHelper.unsafe*：书源站常见证书过期/自签 */
const INSECURE_TLS = { rejectUnauthorized: false } as const;

let insecureAgent: Agent | undefined;

/** 无代理时的默认 dispatcher（忽略 HTTPS 证书校验） */
export function getInsecureTlsAgent(): Agent {
  if (!insecureAgent) {
    insecureAgent = new Agent({ connect: { ...INSECURE_TLS } });
  }
  return insecureAgent;
}

/** Legado getProxyClient 代理字符串解析 */
export function parseLegadoProxy(raw: string): ParsedProxy | null {
  const text = raw.trim();
  if (!text) return null;
  const m = PROXY_RE.exec(text);
  if (!m) return null;
  const scheme = m[1]!.toLowerCase();
  const host = m[2]!;
  const port = m[3]!;
  const username = m[4] ?? "";
  const password = m[5] ?? "";
  const auth =
    username !== "" || password !== ""
      ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`
      : "";
  if (scheme === "http") {
    return { type: "http", uri: `http://${auth}${host}:${port}` };
  }
  const socksScheme = scheme === "socks4" ? "socks4" : "socks5";
  return { type: "socks", uri: `${socksScheme}://${auth}${host}:${port}` };
}

const dispatcherCache = new Map<string, Dispatcher>();
const netAgentCache = new Map<string, NodeHttpAgent>();

/** 设置里的应用默认代理（书源 header / opts.proxy 仍可覆盖书源请求） */
let defaultBookSourceProxy: string | undefined;

/** 未启用代理时的全局 undici Agent（校验证书，供 AI / WebDAV 等） */
let secureDefaultAgent: Agent | undefined;

function getSecureDefaultAgent(): Agent {
  if (!secureDefaultAgent) secureDefaultAgent = new Agent();
  return secureDefaultAgent;
}

function hostnameFromOrigin(origin: string | URL | undefined): string {
  if (origin == null) return "";
  try {
    const u = typeof origin === "string" ? new URL(origin) : origin;
    return u.hostname;
  } catch {
    return "";
  }
}

function isLoopbackHostname(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "::1" ||
    h === "0:0:0:0:0:0:0:1"
  );
}

/**
 * 代理启用时：非本机走 proxy，本机回环直连（本地 LM Studio / A1111 / Ollama 等）。
 * 不关闭/销毁底层 proxy（可能与书源 dispatcher 缓存共用）。
 */
class LoopbackBypassDispatcher extends Dispatcher {
  readonly #proxy: Dispatcher;
  readonly #direct: Agent;

  constructor(proxy: Dispatcher) {
    super();
    this.#proxy = proxy;
    this.#direct = new Agent();
  }

  dispatch(
    options: Dispatcher.DispatchOptions,
    handler: Dispatcher.DispatchHandlers,
  ): boolean {
    if (isLoopbackHostname(hostnameFromOrigin(options.origin))) {
      return this.#direct.dispatch(options, handler);
    }
    return this.#proxy.dispatch(options, handler);
  }

  close(): Promise<void>;
  close(callback: () => void): void;
  close(callback?: () => void): Promise<void> | void {
    if (callback) {
      void this.#direct.close().then(callback, callback);
      return;
    }
    return this.#direct.close();
  }

  destroy(): Promise<void>;
  destroy(err: Error | null): Promise<void>;
  destroy(callback: () => void): void;
  destroy(err: Error | null, callback: () => void): void;
  destroy(
    err?: Error | null | (() => void),
    callback?: () => void,
  ): Promise<void> | void {
    if (typeof err === "function") {
      void this.#direct.destroy().then(err, err);
      return;
    }
    if (callback) {
      void this.#direct.destroy(err ?? null).then(callback, callback);
      return;
    }
    return this.#direct.destroy(err ?? null);
  }
}

/**
 * Node / Electron 内置 `fetch` 与 npm `undici` 不是同一实例；
 * 仅 `setGlobalDispatcher` 不会让裸 `fetch` 走代理。挂上同一套 undici `fetch`。
 */
let undiciGlobalFetchInstalled = false;

function ensureUndiciGlobalFetch(): void {
  if (undiciGlobalFetchInstalled) return;
  undiciGlobalFetchInstalled = true;
  globalThis.fetch = undiciFetch as unknown as typeof globalThis.fetch;
}

function syncAppNetworkGlobalDispatcher(): void {
  ensureUndiciGlobalFetch();
  const proxy = defaultBookSourceProxy;
  if (proxy) {
    const d = getProxyDispatcher(proxy);
    if (d) {
      setGlobalDispatcher(new LoopbackBypassDispatcher(d));
      return;
    }
  }
  setGlobalDispatcher(getSecureDefaultAgent());
}

export function setDefaultBookSourceProxy(proxy?: string | null): void {
  const text = String(proxy ?? "").trim();
  defaultBookSourceProxy = text && parseLegadoProxy(text) ? text : undefined;
  syncAppNetworkGlobalDispatcher();
}

export function getDefaultBookSourceProxy(): string | undefined {
  return defaultBookSourceProxy;
}

export function getProxyDispatcher(proxy?: string | null): Dispatcher | undefined {
  const parsed = parseLegadoProxy(String(proxy ?? "").trim());
  if (!parsed) return undefined;
  const cached = dispatcherCache.get(parsed.uri);
  if (cached) return cached;
  const dispatcher =
    parsed.type === "http"
      ? new ProxyAgent({
          uri: parsed.uri,
          requestTls: { ...INSECURE_TLS },
        })
      : (new SocksProxyAgent(
          parsed.uri,
          // 运行时可进 https.Agent；类型仅并了 http.AgentOptions，需断言
          { ...INSECURE_TLS } as SocksProxyAgentOptions,
        ) as unknown as Dispatcher);
  dispatcherCache.set(parsed.uri, dispatcher);
  return dispatcher;
}

/** 书源 HTTP / 封面：显式 proxy → 全局默认 → 不校验证书的 Agent（对齐 Legado OkHttp） */
export function getBookSourceDispatcher(proxy?: string | null): Dispatcher {
  return (
    getProxyDispatcher(proxy) ??
    getProxyDispatcher(defaultBookSourceProxy) ??
    getInsecureTlsAgent()
  );
}

/**
 * 供 `ws` 等需要 Node `http.Agent` 的出网（如 Edge TTS）。
 * 未启用代理时返回 `undefined`（直连）。
 */
export function getAppProxyNetAgent(): NodeHttpAgent | undefined {
  const proxy = defaultBookSourceProxy;
  if (!proxy) return undefined;
  const parsed = parseLegadoProxy(proxy);
  if (!parsed) return undefined;
  const cached = netAgentCache.get(parsed.uri);
  if (cached) return cached;
  const agent =
    parsed.type === "http"
      ? (new HttpsProxyAgent(parsed.uri) as unknown as NodeHttpAgent)
      : (new SocksProxyAgent(parsed.uri) as unknown as NodeHttpAgent);
  netAgentCache.set(parsed.uri, agent);
  return agent;
}

/** 从请求头中提取 proxy 并移除，对齐 Legado AnalyzeUrl headerMap */
export function extractProxyFromHeaders(
  headers: Record<string, string>,
): { headers: Record<string, string>; proxy?: string } {
  const out = { ...headers };
  const direct = out.proxy ?? out.Proxy;
  if (direct?.trim()) {
    delete out.proxy;
    delete out.Proxy;
    return { headers: out, proxy: direct.trim() };
  }
  return { headers: out };
}
