import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { assetHeaders, handleApi, json } from "../backend/api.mjs";

const apiHost = "127.0.0.1";
const apiPort = Number(process.env.API_PORT || 3101);
const webPort = Number(process.env.PORT || 3000);
const webHost = process.env.WEB_HOST || "127.0.0.1";
const assets = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
};

async function serveWeb(request) {
  const { pathname, search } = new URL(request.url);
  if (pathname.startsWith("/api/")) {
    try {
      const headers = new Headers();
      const contentType = request.headers.get("Content-Type");
      if (contentType) headers.set("Content-Type", contentType);
      return await fetch(`http://${apiHost}:${apiPort}${pathname}${search}`, {
        method: request.method,
        headers,
        body: request.body,
        duplex: "half",
      });
    } catch {
      return json({ error: "行情服务暂时不可用，请稍后重试。" }, 502);
    }
  }

  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
  if (!Object.hasOwn(assets, pathname)) return new Response(null, { status: 404 });
  const [file, type] = assets[pathname];
  const body = request.method === "HEAD" ? null : await readFile(new URL(`../frontend/${file}`, import.meta.url));
  return new Response(body, { headers: { ...assetHeaders, "Content-Type": type } });
}

function listen(host, port, name, handler) {
  const server = createServer(async (incoming, outgoing) => {
    try {
      const body = ["GET", "HEAD"].includes(incoming.method) ? null : Readable.toWeb(incoming);
      const request = new Request(new URL(incoming.url, `http://${host}:${port}`), {
        method: incoming.method,
        headers: incoming.headers,
        body,
        duplex: "half",
      });
      const response = await handler(request);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
      else outgoing.end();
    } catch (error) {
      console.error(error.message);
      outgoing.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      outgoing.end("服务发生错误。");
    }
  });
  server.listen(port, host, () => console.log(`${name} http://${host}:${port}`));
}

const target = process.argv[2];
if (target !== "web") listen(apiHost, apiPort, "API", handleApi);
if (target !== "api") listen(webHost, webPort, "Web", serveWeb);
