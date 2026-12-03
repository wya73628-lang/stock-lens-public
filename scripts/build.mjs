import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const assets = {
  "/": ["frontend/index.html", "text/html; charset=utf-8"],
  "/app.js": ["frontend/app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["frontend/styles.css", "text/css; charset=utf-8"],
};

for (const [path, [file, type]] of Object.entries(assets)) {
  assets[path] = { body: await readFile(new URL(file, root), "utf8"), type };
}

const [api, quotes] = await Promise.all([
  readFile(new URL("backend/api.mjs", root), "utf8"),
  readFile(new URL("backend/quotes.mjs", root), "utf8"),
]);
const backend = quotes + "\n" + api.replace('import { getPublicQuote, getQuote } from "./quotes.mjs";', "");
const worker = `${backend}
const assets = ${JSON.stringify(assets)};

export default {
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) return handleApi(request);
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
    if (!Object.hasOwn(assets, pathname)) return new Response(null, { status: 404 });
    const asset = assets[pathname];
    return new Response(request.method === "HEAD" ? null : asset.body, {
      headers: { ...assetHeaders, "Content-Type": asset.type },
    });
  },
};
`;

await mkdir(new URL("dist/server/", root), { recursive: true });
await writeFile(new URL("dist/server/index.js", root), worker);
