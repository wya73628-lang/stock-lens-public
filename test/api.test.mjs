import { test } from "node:test";
import assert from "node:assert/strict";
import { handleApi } from "../backend/api.mjs";

function request(path, options) {
  return handleApi(new Request(`http://localhost${path}`, options));
}

test("normalizes stock codes and returns the requested mock quote", async () => {
  const response = await request("/api/quote?symbol=%20aapl%20");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const quote = await response.json();
  assert.equal(quote.symbol, "AAPL");
  assert.equal(quote.source, "mock");
  assert.equal(quote.history.length, 30);
  assert.equal(quote.history.at(-1).close, quote.price);
  assert.equal(quote.history.at(-2).close, quote.previousClose);
  assert.equal(quote.history.at(-1).date, quote.asOf);
  assert.equal(quote.history.at(-1).volume, quote.volume);
  assert.ok(quote.history.every((day, index) => index === 0 || day.date > quote.history[index - 1].date));
});

test("retains numeric ticker zeros and generates mock data for other valid symbols", async () => {
  const hongKong = await (await request("/api/quote?symbol=0700.HK")).json();
  assert.equal(hongKong.symbol, "0700.HK");
  assert.equal(hongKong.currency, "HKD");
  const first = await (await request("/api/quote?symbol=demo")).json();
  const second = await (await request("/api/quote?symbol=DEMO")).json();
  assert.deepEqual(first, second);
});

test("returns JSON errors and exposes service health", async () => {
  const malformed = await request("/api/quote?symbol=invalid%20code");
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json()).error, /股票代码/);
  assert.equal((await request("/api/quote")).status, 400);
  assert.equal((await request("/api/missing")).status, 404);
  assert.equal((await request("/api/quote", { method: "PUT" })).status, 405);
  assert.deepEqual(await (await request("/api/health")).json(), { status: "ok", source: "mock" });
});

test("accepts a stock symbol in the request body and rejects malformed or oversized queries", async () => {
  const post = (body, type = "application/json") => request("/api/quote", {
    method: "POST",
    headers: { "Content-Type": type },
    body,
  });
  const valid = await post('{"symbol":" 0700.hk "}');
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get("cache-control"), "no-store");
  assert.equal((await valid.json()).symbol, "0700.HK");
  assert.equal((await post('{"symbol":123}')).status, 400);
  assert.equal((await post("{")).status, 400);
  assert.equal((await post(" ".repeat(257))).status, 413);
  assert.equal((await post("AAPL", "text/plain")).status, 415);
});
