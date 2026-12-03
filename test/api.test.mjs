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

test("normalizes the seven scores, exposes both sides, and evaluates conditional references", async () => {
  const ratings = ["强烈偏空", "偏空", "中性", "偏多", "强烈偏多"];
  for (const symbol of ["600519.SH", "300750.SZ", "MSFT", "MOCKTEST"]) {
    const quote = await (await request(`/api/quote?symbol=${symbol}`)).json();
    const { score, rating, dimensions, debate, reference, aShare } = quote.analysis;
    assert.deepEqual(dimensions.map(({ label }) => label), ["趋势", "动量", "资金", "估值", "基本面", "消息面", "A 股特色"]);
    assert.equal(aShare === null, dimensions.at(-1).score === null);
    const applicable = dimensions.filter((item) => item.score !== null);
    assert.ok(applicable.every((item) => Number.isInteger(item.score) && Math.abs(item.score) <= 100));
    const weighted = applicable.reduce((sum, item) => sum + item.weight * item.score, 0);
    assert.equal(score, Math.round(weighted / applicable.reduce((sum, item) => sum + item.weight, 0)));
    assert.equal(rating, ratings[score <= -60 ? 0 : score <= -25 ? 1 : score < 25 ? 2 : score < 60 ? 3 : 4]);
    assert.ok(debate.bull.length && debate.bear.length);
    assert.ok(reference.support <= reference.resistance);
    assert.equal(reference.buySignal, quote.price > reference.resistance && quote.volume >= reference.volumeFloor && score >= 25);
    assert.equal(reference.sellSignal, quote.price < reference.support || score <= -25);
  }
});

test("uses the board-specific limit and keeps the former 5% ST band as a labeled comparison", async () => {
  for (const [symbol, board, rate] of [
    ["600519", "沪市主板", 10], ["000001.SZ", "深市主板", 10],
    ["688981.SH", "科创板", 20], ["300750.SZ", "创业板", 20],
    ["920001.BJ", "北交所", 30], ["STDEMO.SH", "沪市主板", 10],
  ]) {
    const quote = await (await request(`/api/quote?symbol=${symbol}`)).json();
    const { aShare } = quote.analysis;
    assert.equal(quote.currency, "CNY");
    assert.equal(aShare.board, board);
    assert.equal(aShare.limits.rate, rate);
    const cents = Math.round(quote.previousClose * 100);
    assert.equal(aShare.limits.up, Math.round(cents * (100 + rate) / 100) / 100);
    assert.equal(aShare.limits.down, Math.round(cents * (100 - rate) / 100) / 100);
    assert.equal(aShare.riskWarning, symbol === "STDEMO.SH");
    assert.equal(aShare.historicalLimits?.rate, symbol === "STDEMO.SH" ? 5 : undefined);
    assert.ok(aShare.sector.rank > 0 && aShare.sector.rank <= aShare.sector.total);
    assert.equal(aShare.dragonTiger.seats.length, 3);
    assert.ok(aShare.unlocks[0].date > quote.asOf && aShare.unlocks[1].date > aShare.unlocks[0].date);
    assert.match(aShare.settlement, /下一交易日/);
  }
  const index = await (await request("/api/quote?symbol=399001.SZ")).json();
  assert.equal(index.analysis.aShare, null);
  assert.equal(index.exchange, "SZSE");
  assert.equal(index.currency, "CNY");
});
