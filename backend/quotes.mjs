const listings = {
  AAPL: { name: "Apple Inc.", exchange: "NASDAQ", currency: "USD", price: 232.61, change: 4.21 },
  NVDA: { name: "NVIDIA Corporation", exchange: "NASDAQ", currency: "USD", price: 146.32, change: 3.57 },
  MSFT: { name: "Microsoft Corporation", exchange: "NASDAQ", currency: "USD", price: 424.18, change: -3.62 },
  TSLA: { name: "Tesla, Inc.", exchange: "NASDAQ", currency: "USD", price: 268.45, change: -5.12 },
  "0700.HK": { name: "腾讯控股", exchange: "HKEX", currency: "HKD", price: 422.60, change: 6.40 },
  "600519.SH": { name: "贵州茅台", exchange: "SSE", currency: "CNY", price: 1518.35, change: 16.25 },
};

const sampleDate = "2026-11-27";
const curve = [1, 4, 1, 8, 6, 11, 4, 6, 12, 9, 14, 11, 15, 21, 12, 15, 17, 26, 23, 29, 24, 30, 28, 33, 30, 36, 31, 37, 36, 41];
const round = (value) => Math.round(value * 100) / 100;

function baseline(symbol) {
  let seed = 0;
  for (const char of symbol) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  return seed;
}

export function getQuote(symbol) {
  const seed = baseline(symbol);
  const market = symbol.endsWith(".HK") ? ["HKEX", "HKD"]
    : /\.(SH|SS|SZ)$/.test(symbol) ? [symbol.endsWith(".SZ") ? "SZSE" : "SSE", "CNY"]
    : ["模拟市场", "USD"];
  const mockPrice = round(20 + (seed % 48000) / 100);
  const quote = Object.hasOwn(listings, symbol) ? listings[symbol] : {
    name: `${symbol} 模拟报价`,
    exchange: market[0],
    currency: market[1],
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
    const swing = curve[i] + (symbol === "AAPL" ? 0 : ((seed >>> (i % 20)) % 7) - 3);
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

  return {
    symbol, ...quote, open, high, low, previousClose,
    changePercent: round(quote.change / previousClose * 100),
    volume: history.at(-1).volume,
    history, asOf: sampleDate, source: "mock",
  };
}
