import { getPublicQuote, getQuote } from "./quotes.mjs";

const safeHeaders = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export const assetHeaders = {
  ...safeHeaders,
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'self' https://api.ashareapi.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...safeHeaders, "Cache-Control": "no-store", ...headers } });
}

async function readPostedSymbol(request) {
  const type = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return json({ error: "请提交 JSON 格式的查询。" }, 415);
  if (!request.body) return "";

  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  try {
    for await (const chunk of request.body) {
      bytes += chunk.byteLength;
      if (bytes > 256) return json({ error: "查询内容过长。" }, 413);
      body += decoder.decode(chunk, { stream: true });
    }
    const value = JSON.parse(body + decoder.decode())?.symbol;
    return typeof value === "string" ? value : "";
  } catch {
    return json({ error: "无法读取查询内容。" }, 400);
  }
}

export async function handleApi(request) {
  const url = new URL(request.url);
  const isQuote = url.pathname === "/api/quote";
  if (url.pathname === "/api/market") {
    if (request.method !== "POST") {
      return json({ error: "公开行情查询仅接受 POST 请求。" }, 405, { Allow: "POST" });
    }
    const input = await readPostedSymbol(request);
    if (input instanceof Response) return input;
    const market = await getPublicQuote(input.trim().toUpperCase());
    return market ? json(market) : json({ error: "请输入可查询的公开市场股票代码，例如 600519.SH 或 AAPL。" }, 400);
  }
  if (request.method !== "GET" && !(isQuote && request.method === "POST")) {
    const allow = isQuote ? "GET, POST" : "GET";
    return json({ error: "此接口不支持该请求方式。" }, 405, { Allow: allow });
  }
  if (url.pathname === "/api/health") return json({ status: "ok", source: "mock" });
  if (!isQuote) return json({ error: "接口不存在。" }, 404);

  const input = request.method === "POST" ? await readPostedSymbol(request) : (url.searchParams.get("symbol") ?? "");
  if (input instanceof Response) return input;
  const symbol = input.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,10}(?:[.-][A-Z0-9]{1,5})?$/.test(symbol)) {
    return json({ error: "请输入有效的股票代码，例如 AAPL、0700.HK 或 600519.SH。" }, 400);
  }

  return json(getQuote(symbol));
}
