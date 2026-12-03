const listings = {
  AAPL: { name: "Apple Inc.", exchange: "NASDAQ", currency: "USD", price: 232.61, change: 4.21 },
  NVDA: { name: "NVIDIA Corporation", exchange: "NASDAQ", currency: "USD", price: 146.32, change: 3.57 },
  MSFT: { name: "Microsoft Corporation", exchange: "NASDAQ", currency: "USD", price: 424.18, change: -3.62 },
  TSLA: { name: "Tesla, Inc.", exchange: "NASDAQ", currency: "USD", price: 268.45, change: -5.12 },
  "0700.HK": { name: "腾讯控股", exchange: "HKEX", currency: "HKD", price: 422.60, change: 6.40 },
  "600519.SH": { name: "贵州茅台", price: 1518.35, change: 16.25 },
  "688981.SH": { name: "中芯国际", price: 103.68, change: 2.18 },
  "300750.SZ": { name: "宁德时代", price: 268.85, change: -3.20 },
  "920001.BJ": { name: "北交所模拟样本", price: 28.46, change: 0.97 },
  "STDEMO.SH": { name: "ST 风险警示模拟样本", price: 14.68, change: -0.41 },
};

const sampleDate = "2026-11-27";
const curve = [1, 4, 1, 8, 6, 11, 4, 6, 12, 9, 14, 11, 15, 21, 12, 15, 17, 26, 23, 29, 24, 30, 28, 33, 30, 36, 31, 37, 36, 41];
const round = (value) => Math.round(value * 100) / 100;
const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const percent = (value, base) => (value / base - 1) * 100;
const scoreOf = (value) => Math.max(-100, Math.min(100, Math.round(value)));
const signed = (value, suffix = "%") => `${value > 0 ? "+" : ""}${value.toFixed(1)}${suffix}`;
const sectorNames = ["食品饮料", "半导体", "电力设备", "医药生物", "有色金属", "软件服务", "汽车零部件", "银行"];
const exampleSectors = new Map([["600519", 0], ["688981", 1], ["300750", 2]]);
const ratings = [
  { minimum: 60, name: "强烈偏多" },
  { minimum: 25, name: "偏多" },
  { minimum: -24, name: "中性" },
  { minimum: -59, name: "偏空" },
  { minimum: -100, name: "强烈偏空" },
];

function baseline(symbol) {
  let seed = 0;
  for (const char of symbol) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  return seed;
}

function mainlandMarket(symbol) {
  const [code, suffix] = symbol.split(".");
  if (symbol === "STDEMO.SH") {
    return { code, suffix: "SH", exchange: "SSE", board: "沪市主板", rate: 10, riskWarning: true };
  }
  if ((!suffix || suffix === "BJ") && /^(?:920\d{3}|[48]\d{5})$/.test(code)) {
    return { code, suffix: "BJ", exchange: "BSE", board: "北交所", rate: 30 };
  }
  if ((!suffix || suffix === "SH" || suffix === "SS") && /^(60[0135]|68[89])\d{3}$/.test(code)) {
    const star = /^(688|689)/.test(code);
    return { code, suffix: "SH", exchange: "SSE", board: star ? "科创板" : "沪市主板", rate: star ? 20 : 10 };
  }
  if ((!suffix || suffix === "SZ") && /^(00[0-3]|30[01])\d{3}$/.test(code)) {
    const growth = /^(300|301)/.test(code);
    return { code, suffix: "SZ", exchange: "SZSE", board: growth ? "创业板" : "深市主板", rate: growth ? 20 : 10 };
  }
  return null;
}

function priceLimits(previousClose, rate) {
  const cents = Math.round(previousClose * 100);
  return {
    rate,
    up: Math.round(cents * (100 + rate) / 100) / 100,
    down: Math.round(cents * (100 - rate) / 100) / 100,
  };
}

function dateAfter(days) {
  const date = new Date(sampleDate);
  date.setUTCDate(date.getUTCDate() + days);
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function mainlandAnalysis(market, quote, sample) {
  const sectorIndex = exampleSectors.get(market.code) ?? Math.floor(sample(1) * sectorNames.length);
  const sectors = sectorNames.map((name, index) => ({
    name, recent: round(sample(2 + index) * 12 - 5), earlier: round(sample(10 + index) * 12 - 5),
  }));
  const sector = sectors[sectorIndex];
  const rank = [...sectors].sort((a, b) => b.recent - a.recent).indexOf(sector) + 1;
  const previousRank = [...sectors].sort((a, b) => b.earlier - a.earlier).indexOf(sector) + 1;
  const stage = rank <= 2 ? "领先" : rank < previousRank ? "轮动回暖" : rank >= 7 ? "相对承压" : "震荡分化";
  const seats = ["模拟短线席位 A", "模拟短线席位 B", "模拟机构席位"].map((name, index) => {
    const buy = round(12 + sample(18 + index) * 90);
    const sell = round(12 + sample(21 + index) * 90);
    return { name, buy, sell, net: round(buy - sell) };
  });
  const net = round(seats.reduce((sum, seat) => sum + seat.net, 0));
  const unlocks = [
    { date: dateAfter(8 + Math.floor(sample(24) * 12)), sharePercent: round(0.2 + sample(25) * 3.8) },
    { date: dateAfter(30 + Math.floor(sample(26) * 14)), sharePercent: round(0.5 + sample(27) * 6.5) },
  ];
  return {
    board: market.board,
    riskWarning: Boolean(market.riskWarning),
    limits: priceLimits(quote.previousClose, market.rate),
    historicalLimits: market.riskWarning ? priceLimits(quote.previousClose, 5) : null,
    sector: { name: sector.name, recent: sector.recent, rank, previousRank, total: sectors.length, stage },
    dragonTiger: { date: sampleDate, net, seats },
    unlocks,
    settlement: "A 股当日买入的股票通常须到下一交易日才能卖出。",
  };
}

function scoreQuote(quote, seed, mainland) {
  const sample = (offset) => {
    const mixed = Math.imul((seed + Math.imul(offset + 1, 0x9e3779b9)) ^ (seed >>> 15), 0x85ebca6b);
    return ((mixed ^ (mixed >>> 13)) >>> 0) / 4294967296;
  };
  const aShare = mainland ? mainlandAnalysis(mainland, quote, sample) : null;
  const prices = quote.history.map(({ close }) => close);
  const trend = percent(quote.price, average(prices.slice(-20)));
  const momentum = percent(quote.price, prices.at(-6));
  const flow = sample(28) * 16 - 8;
  const pe = round(10 + sample(29) * 45);
  const benchmarkPe = round(18 + sample(30) * 26);
  const valuationGap = percent(benchmarkPe, pe);
  const revenue = sample(31) * 54 - 22;
  const profit = sample(32) * 72 - 30;
  const positive = Math.floor(sample(33) * 6);
  const negative = Math.floor(sample(34) * 6);
  const aShareScore = aShare
    ? aShare.sector.recent * 10 + aShare.dragonTiger.net / 4 - aShare.unlocks[0].sharePercent * 8 - (aShare.riskWarning ? 25 : 0)
    : null;
  const dimension = (label, weight, value, evidence) => ({
    label, weight, score: value === null ? null : scoreOf(value), evidence,
  });
  const dimensions = [
    dimension("趋势", 20, trend * 16, `相对 20 日均线 ${signed(trend)}`),
    dimension("动量", 15, momentum * 22, `最近 5 个样本交易日收益 ${signed(momentum)}`),
    dimension("资金", 15, flow * 13, `模拟净流入占成交额 ${signed(flow)}`),
    dimension("估值", 10, valuationGap * 1.7, `模拟市盈率 ${pe.toFixed(1)} 倍，参照组 ${benchmarkPe.toFixed(1)} 倍`),
    dimension("基本面", 15, revenue * 1.5 + profit * 1.8, `模拟营收同比 ${signed(revenue)}，净利润同比 ${signed(profit)}`),
    dimension("消息面", 10, (positive - negative) * 20, `模拟正向事件 ${positive} 项，负向事件 ${negative} 项`),
    dimension("A 股特色", 15, aShareScore, aShare
      ? `${aShare.sector.stage}，近端模拟解禁 ${aShare.unlocks[0].sharePercent.toFixed(2)}%`
      : "仅适用 A 股样本"),
  ];
  const applicable = dimensions.filter(({ score }) => score !== null);
  const score = scoreOf(applicable.reduce((sum, item) => sum + item.score * item.weight, 0)
    / applicable.reduce((sum, item) => sum + item.weight, 0));
  const argumentsFor = [...applicable].filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 2);
  const argumentsAgainst = [...applicable].filter((item) => item.score < 0).sort((a, b) => a.score - b.score).slice(0, 2);
  const priorPrices = prices.slice(-11, -1);
  const resistance = Math.max(...priorPrices);
  const support = Math.min(...priorPrices.slice(-5));
  const volumeFloor = Math.round(average(quote.history.slice(-21, -1).map(({ volume }) => volume)) * 1.3);
  const buySignal = quote.price > resistance && quote.volume >= volumeFloor && score >= 25;
  const sellSignal = quote.price < support || score <= -25;
  return {
    score, rating: ratings.find(({ minimum }) => score >= minimum).name, dimensions,
    debate: {
      bull: argumentsFor.length ? argumentsFor.map(({ label, evidence }) => `${label} · ${evidence}`)
        : ["现有样本没有给出正向维度，需等待趋势改善。"],
      bear: argumentsAgainst.length ? argumentsAgainst.map(({ label, evidence }) => `${label} · ${evidence}`)
        : [`若收盘跌破近期样本支撑 ${support.toFixed(2)} ${quote.currency}，偏多假设失效。`],
    },
    reference: { resistance, support, volumeFloor, buySignal, sellSignal },
    aShare,
  };
}

export function getQuote(symbol) {
  const mainland = mainlandMarket(symbol);
  const lookup = mainland ? `${mainland.code}.${mainland.suffix}` : symbol;
  const seed = baseline(lookup);
  const market = mainland ? [mainland.exchange, "CNY"]
    : symbol.endsWith(".HK") ? ["HKEX", "HKD"]
    : /\.(SH|SS|SZ)$/.test(symbol) ? [symbol.endsWith(".SZ") ? "SZSE" : "SSE", "CNY"]
    : ["模拟市场", "USD"];
  const mockPrice = round(20 + (seed % 48000) / 100);
  const quote = Object.hasOwn(listings, lookup) ? listings[lookup] : {
    name: `${lookup} 模拟报价`,
    price: mockPrice,
    change: round(mockPrice * ((seed % 401) - 200) / 10000),
  };
  const previousClose = round(quote.price - quote.change);
  const direction = quote.change < 0 ? -1 : 1;
  const open = round(previousClose + quote.change * 0.22);
  const high = round(Math.max(open, quote.price) + quote.price * 0.0082);
  const low = round(Math.min(open, quote.price) - quote.price * 0.0045);

  const history = [];
  const day = new Date(sampleDate);
  for (let i = curve.length - 1; i >= 0; i--) {
    while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() - 1);
    const swing = curve[i] + (lookup === "AAPL" ? 0 : ((seed >>> (i % 20)) % 7) - 3);
    let close = round(quote.price * (1 - direction * (41 - swing) * 0.00225));
    if (i === curve.length - 1) close = quote.price;
    if (i === curve.length - 2) close = previousClose;
    history.unshift({
      date: day.toISOString().slice(0, 10),
      close,
      volume: 17000000 + ((Math.imul(seed, i + 17) >>> 0) % 59000000),
    });
    day.setUTCDate(day.getUTCDate() - 1);
  }

  const snapshot = {
    symbol, exchange: market[0], currency: market[1], ...quote, open, high, low, previousClose,
    changePercent: round(quote.change / previousClose * 100),
    volume: history.at(-1).volume,
    history, asOf: sampleDate, source: "mock",
  };
  return { ...snapshot, analysis: scoreQuote(snapshot, seed, mainland) };
}

const publicMarketOrigin = "https://api.ashareapi.com";
const publicMarketCache = new Map();
const publicMarketRefreshMs = 300_000;

function publicSymbol(symbol) {
  const mainland = mainlandMarket(symbol);
  if (mainland && /^\d{6}$/.test(mainland.code)) {
    const canonical = `${mainland.code}.${mainland.suffix}`;
    return {
      symbol: canonical,
      providerCode: mainland.suffix.toLowerCase() + mainland.code,
      exchange: mainland.exchange,
      currency: "CNY",
      name: mainland.suffix !== "BJ" ? listings[canonical]?.name ?? canonical : canonical,
    };
  }
  if (/^\d{4,5}\.HK$/.test(symbol)) {
    const code = symbol.split(".")[0];
    const canonical = `${code.padStart(4, "0")}.HK`;
    return { symbol: canonical, providerCode: "hk" + code.padStart(5, "0"),
      exchange: "HKEX", currency: "HKD", name: listings[canonical]?.name ?? canonical };
  }
  if (/^[A-Z]{1,5}(?:\.US)?$/.test(symbol)) {
    const code = symbol.replace(/\.US$/, "");
    return { symbol: code, providerCode: "us" + code,
      exchange: "美股", currency: "USD", name: listings[code]?.name ?? code };
  }
  return null;
}

function marketNumber(value) {
  if (typeof value === "string" && value.trim() !== "") value = Number(value);
  return Number.isFinite(value) ? value : null;
}

function marketBars(result) {
  if (!Array.isArray(result.items)) return [];
  const dates = new Map();
  for (const item of result.items) {
    if (!item || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    const open = marketNumber(item.open);
    const close = marketNumber(item.last);
    const high = marketNumber(item.high);
    const low = marketNumber(item.low);
    if ([open, close, high, low].some((price) => price === null || price <= 0)) continue;
    if (high < Math.max(open, close) || low > Math.min(open, close)) continue;
    dates.set(item.date, { date: item.date, open, close, high, low,
      volume: marketNumber(item.volume), turnover: marketNumber(item.turnover) });
  }
  return [...dates.values()].sort((left, right) => left.date.localeCompare(right.date));
}

async function fetchMarketSection(endpoint, providerCode, options) {
  const url = new URL(`/v1/${endpoint}`, publicMarketOrigin);
  url.search = new URLSearchParams({ code: providerCode, ...options });
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 429) return { state: "limited" };
    if (!response.ok) return { state: "unavailable" };
    if (Number(response.headers.get("Content-Length")) > 262144) return { state: "unavailable" };
    const body = await response.text();
    if (body.length > 262144) return { state: "unavailable" };
    const envelope = JSON.parse(body);
    if (envelope.ok !== true || !Array.isArray(envelope.data)) return { state: "unavailable" };
    return {
      state: envelope.data.length ? "ok" : "empty",
      items: envelope.data,
      stale: envelope.stale === true || envelope.degraded === true,
    };
  } catch {
    return { state: "unavailable" };
  }
}

function publicMarketSection(endpoint, providerCode, options = {}) {
  const entryId = `${endpoint}/${providerCode}`;
  const existing = publicMarketCache.get(entryId);
  if (existing && existing.until > Date.now()) return existing.result;
  if (existing) publicMarketCache.delete(entryId);
  if (publicMarketCache.size >= 96) publicMarketCache.delete(publicMarketCache.keys().next().value);
  const entry = { until: Date.now() + 10_000, result: null };
  entry.result = fetchMarketSection(endpoint, providerCode, options).then((result) => {
    entry.until = Date.now() + (result.state === "ok" && !result.stale ? publicMarketRefreshMs : 60_000);
    return result;
  });
  publicMarketCache.set(entryId, entry);
  return entry.result;
}

export async function getPublicQuote(input) {
  const instrument = publicSymbol(input);
  if (!instrument) return null;
  const { symbol, providerCode, exchange, currency, name } = instrument;
  const [latest, history] = await Promise.all([
    publicMarketSection("quote", providerCode),
    publicMarketSection("kline", providerCode, { period: "day", count: 160 }),
  ]);
  const quoteBars = marketBars(latest);
  const current = quoteBars.at(-1);
  const prior = quoteBars.at(-2);
  const historyBars = marketBars(history).slice(-160);
  const change = current && prior ? round(current.close - prior.close) : null;
  const retryQuote = !current && latest.state !== "limited";
  const retryHistory = !historyBars.length && history.state !== "limited";
  return {
    symbol, name, exchange, currency, source: "public", provider: "A 股数据 API",
    price: current?.close ?? null, open: current?.open ?? null, high: current?.high ?? null, low: current?.low ?? null,
    previousClose: prior?.close ?? null, change, changePercent: change !== null ? round(change / prior.close * 100) : null,
    volume: current?.volume ?? null, turnover: current?.turnover ?? null, asOf: current?.date ?? null,
    history: historyBars.length ? historyBars : quoteBars.slice(-30),
    quoteState: current ? (latest.stale ? "stale" : "ok") : latest.state === "ok" ? "empty" : latest.state,
    historyState: historyBars.length ? (history.stale ? "stale" : "ok")
      : quoteBars.length ? "partial" : history.state === "ok" ? "empty" : history.state,
    ...(retryQuote || retryHistory ? {
      directFallback: { code: providerCode, quote: retryQuote, history: retryHistory },
    } : {}),
  };
}
