const byId = (id) => document.getElementById(id);
const form = byId("quote-form");
const input = byId("symbol");
const submit = byId("search-submit");
const feedback = byId("search-feedback");
const status = byId("service-status");
const layout = byId("quote-layout");
const queryStatus = byId("query-status");
const canvas = byId("chart");
const tooltip = byId("chart-tooltip");
const chartLive = byId("chart-live");
const quickPicks = [...document.querySelectorAll("[data-symbol]")];
const modes = [...document.querySelectorAll("[data-mode]")];
const ranges = [...document.querySelectorAll("[data-range]")];
const formatPrice = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatVolume = new Intl.NumberFormat("zh-CN");

let pending;
let quote;
let mode;
let days;
let points = [];
let highlighted = null;
let plot;

function text(id, value) {
  byId(id).textContent = value;
}

function setService(online) {
  status.classList.toggle("online", online);
  status.classList.toggle("offline", !online);
  status.lastElementChild.textContent = online ? "服务在线" : "连接异常";
}

function clearFeedback() {
  feedback.hidden = true;
  feedback.textContent = "";
  input.removeAttribute("aria-invalid");
}

function marketNumber(value) {
  if (typeof value === "string" && value.trim()) value = Number(value);
  return Number.isFinite(value) ? value : null;
}

async function directMarketBars(endpoint, code, signal) {
  const url = new URL("/v1/" + endpoint, "https://api.ashareapi.com");
  url.searchParams.set("code", code);
  if (endpoint === "kline") {
    url.searchParams.set("period", "day");
    url.searchParams.set("count", "160");
  }
  try {
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal,
    });
    if (response.status === 429) return { state: "limited", bars: [] };
    if (!response.ok || Number(response.headers.get("Content-Length")) > 262144) return null;
    const body = await response.text();
    if (body.length > 262144) return null;
    const data = JSON.parse(body);
    if (data.ok !== true || !Array.isArray(data.data)) return null;
    const byDate = new Map();
    for (const row of data.data) {
      if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
      const [open, close, high, low] = [row.open, row.last, row.high, row.low].map(marketNumber);
      if ([open, close, high, low].some(price => price === null || price <= 0)) continue;
      if (high < Math.max(open, close) || low > Math.min(open, close)) continue;
      byDate.set(row.date, {
        date: row.date, open, close, high, low,
        volume: marketNumber(row.volume), turnover: marketNumber(row.turnover),
      });
    }
    return {
      state: data.stale === true || data.degraded === true ? "stale" : "ok",
      bars: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  } catch {
    return null;
  }
}

async function tryDirectMarket(result, signal) {
  const fallback = result.directFallback;
  if (!fallback || !/^(?:sh\d{6}|sz\d{6}|bj\d{6}|hk\d{5}|us[A-Z]{1,5})$/.test(fallback.code)) return;
  queryStatus.textContent = "正在尝试直连公开行情源…";
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const [latest, history] = await Promise.all([
    fallback.quote ? directMarketBars("quote", fallback.code, requestSignal) : null,
    fallback.history ? directMarketBars("kline", fallback.code, requestSignal) : null,
  ]);
  if (signal.aborted) return;
  const current = latest?.bars.at(-1);
  if (current) {
    const previousClose = latest.bars.at(-2)?.close ?? null;
    const change = previousClose === null ? null : current.close - previousClose;
    Object.assign(result, {
      price: current.close, open: current.open, high: current.high, low: current.low,
      volume: current.volume, turnover: current.turnover, asOf: current.date,
      previousClose, change, changePercent: change === null ? null : change / previousClose * 100,
      quoteState: latest.state, directQuote: true,
    });
  } else if (latest?.state === "limited") {
    result.quoteState = "limited";
  }
  if (history?.bars.length) {
    result.history = history.bars.slice(-160);
    result.historyState = history.state;
    result.directHistory = true;
  } else if (current && !result.history.length) {
    result.history = latest.bars.slice(-30);
    result.historyState = "partial";
  } else if (history?.state === "limited" && !result.history.length) {
    result.historyState = "limited";
  }
}

async function query(value) {
  const symbol = value.trim().toUpperCase();
  pending?.abort();
  const current = new AbortController();
  pending = current;
  input.value = symbol;
  clearFeedback();
  layout.setAttribute("aria-busy", "true");
  submit.textContent = "查询中…";
  queryStatus.textContent = symbol ? `正在查询 ${symbol}` : "正在检查股票代码";

  try {
    const response = await fetch(mode === "public" ? "/api/market" : "/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol }),
      signal: AbortSignal.any([current.signal, AbortSignal.timeout(18000)]),
    });
    const result = await response.json();
    if (current.signal.aborted) return;
    setService(response.status < 500);
    if (!response.ok) {
      if (response.status === 400) input.setAttribute("aria-invalid", "true");
      feedback.textContent = result.error || "查询失败，请稍后重试。";
      feedback.hidden = false;
      queryStatus.textContent = "";
      if (!quote) text("company", "等待查询");
      return;
    }

    if (result.source === "public") await tryDirectMarket(result, current.signal);
    if (current.signal.aborted) return;
    quote = result;
    renderQuote();
    queryStatus.textContent = `已收到 ${quote.symbol} 的${mode === "public" ? "市场数据响应" : "模拟行情"}`;
  } catch {
    if (current.signal.aborted) return;
    setService(false);
    feedback.textContent = "无法连接行情服务，请稍后重试。";
    feedback.hidden = false;
    queryStatus.textContent = "";
    if (!quote) text("company", "等待查询");
  } finally {
    if (pending === current) {
      pending = undefined;
      layout.setAttribute("aria-busy", "false");
      submit.textContent = "查询行情";
    }
  }
}

function selectMode(next) {
  if (mode === next) return;
  mode = next;
  quote = null;
  const isPublic = mode === "public";
  const availableRanges = isPublic ? [20, 60, 160] : [7, 14, 30];
  days = availableRanges.at(-1);
  for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  for (const button of quickPicks) {
    button.hidden = isPublic && button.hasAttribute("data-mock-only");
    button.setAttribute("aria-pressed", "false");
  }
  ranges.forEach((button, index) => {
    button.dataset.range = availableRanges[index];
    button.textContent = `${availableRanges[index]} 日`;
    button.setAttribute("aria-pressed", String(availableRanges[index] === days));
  });
  byId("analysis-section").hidden = true;
  byId("ashare-section").hidden = true;
  byId("market-message").hidden = true;
  byId("turnover-row").hidden = !isPublic;
  text("chart-title", isPublic ? "日 K 线 · 前复权" : "收盘价走势");
  text("previous-label", isPublic ? "前一交易日收盘" : "昨收价");
  text("volume-label", isPublic ? "成交量（源口径）" : "成交量");
  text("date-label", isPublic ? "行情日期" : "样本日期");
  text("footer-source", isPublic ? "数据来源 · A 股数据 API" : "数据来源 · 模拟样本");
  text("market-source", isPublic ? "A 股数据 API · 免费档约 5 分钟更新" : "");
  text("company", "加载行情");
  for (const field of ["ticker-mark", "ticker", "exchange", "price", "change", "open", "high", "low", "previous-close", "volume", "turnover", "as-of"]) {
    text(field, "—");
  }
  text("currency", "");
  byId("change").className = "change";
  byId("as-of").removeAttribute("datetime");
  byId("chart-empty").hidden = true;
  updateChart();
  query(isPublic && input.value === "STDEMO.SH" ? "600519.SH" : input.value);
}

function displayNumber(formatter, value) {
  return Number.isFinite(value) ? formatter.format(value) : "—";
}

function showMarketState() {
  const statusByState = {
    limited: "上游已限流，请稍后重试。",
    unavailable: "数据源暂时不可用。",
    empty: "未返回该标的的数据。",
    stale: "数据源返回的是上次成功获取的数据。",
    partial: "160 日序列暂不可用，图表展示报价接口提供的近期日线。",
  };
  const parts = [["报价", quote.quoteState], ["K 线", quote.historyState]]
    .filter(([, state]) => Object.hasOwn(statusByState, state))
    .map(([label, state]) => `${label}：${statusByState[state]}`);
  const message = byId("market-message");
  if (quote.price === null && !quote.history.length) parts.push("可切换到上方的「Mock 演示」继续验收查询流程。");
  message.textContent = parts.join(" ");
  message.hidden = !parts.length;
  const directSections = [
    quote.directQuote && "报价",
    (quote.directHistory || (quote.directQuote && quote.historyState === "partial")) && "K 线",
  ].filter(Boolean);
  text("market-source", directSections.length
    ? `A 股数据 API · ${directSections.join("及")}由浏览器直连获取 · 免费档约 5 分钟更新`
    : "A 股数据 API · 免费档约 5 分钟更新");
}

function renderQuote() {
  text("ticker-mark", quote.symbol[0]);
  text("company", quote.name);
  text("ticker", quote.symbol);
  text("exchange", quote.exchange);
  text("price", displayNumber(formatPrice, quote.price));
  text("currency", quote.currency);
  const sign = quote.change > 0 ? "+" : quote.change < 0 ? "−" : "";
  const change = byId("change");
  change.classList.toggle("up", quote.change > 0);
  change.classList.toggle("down", quote.change < 0);
  change.classList.toggle("cn-color", quote.source === "public" && quote.currency === "CNY");
  change.textContent = Number.isFinite(quote.change) && Number.isFinite(quote.changePercent)
    ? `${sign}${formatPrice.format(Math.abs(quote.change))} (${sign}${Math.abs(quote.changePercent).toFixed(2)}%)` : "—";
  text("open", displayNumber(formatPrice, quote.open));
  text("high", displayNumber(formatPrice, quote.high));
  text("low", displayNumber(formatPrice, quote.low));
  text("previous-close", displayNumber(formatPrice, quote.previousClose));
  text("volume", displayNumber(formatVolume, quote.volume));
  text("turnover", Number.isFinite(quote.turnover) ? `${formatPrice.format(quote.turnover)}%` : "—");
  text("as-of", quote.asOf ?? "—");
  if (quote.asOf) byId("as-of").dateTime = quote.asOf;
  else byId("as-of").removeAttribute("datetime");
  for (const button of quickPicks) button.setAttribute("aria-pressed", String(button.dataset.symbol === quote.symbol));
  if (quote.analysis) renderAnalysis(quote.analysis);
  if (quote.source === "public") showMarketState();
  updateChart();
}

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function signedNumber(value, digits = 0) {
  const prefix = value > 0 ? "+" : value < 0 ? "−" : "";
  return prefix + Math.abs(value).toFixed(digits);
}

function tone(value) {
  return value > 0 ? "up-text" : value < 0 ? "down-text" : "";
}

function renderAnalysis(analysis) {
  const { score, rating, dimensions, debate, reference, aShare } = analysis;
  byId("analysis-section").hidden = false;
  text("total-score", signedNumber(score));
  byId("total-score").className = tone(score);
  text("rating", rating);
  byId("rating").className = `rating ${tone(score)}`;
  byId("total-meter").value = score;
  byId("dimensions").replaceChildren(...dimensions.map(({ label, score: value, evidence }) => {
    const row = element("li", undefined, "dimension-row");
    row.append(element("strong", label), element("span", evidence, "dimension-evidence"),
      element("span", value === null ? "—" : signedNumber(value), `dimension-value ${tone(value)}`));
    return row;
  }));
  byId("bull-case").replaceChildren(...debate.bull.map((point) => element("li", point)));
  byId("bear-case").replaceChildren(...debate.bear.map((point) => element("li", point)));
  const { resistance, support, volumeFloor, buySignal, sellSignal } = reference;
  const state = sellSignal ? "样本触发卖出观察" : buySignal ? "样本触发买入观察" : "样本处于观望区间";
  text("reference-status", state);
  byId("reference-status").className = `reference-status ${tone(sellSignal ? -1 : buySignal ? 1 : 0)}`;
  text("buy-reference", `收盘突破 ${formatPrice.format(resistance)} ${quote.currency}，成交量达到 ${formatVolume.format(volumeFloor)}，且评分 ≥ +25。`);
  text("sell-reference", `收盘跌破 ${formatPrice.format(support)} ${quote.currency}，或评分 ≤ −25。`);
  renderMainland(aShare);
}

function tableRow(...values) {
  const row = element("tr");
  row.append(...values.map((value) => element("td", value)));
  return row;
}

function renderMainland(aShare) {
  byId("ashare-section").hidden = !aShare;
  if (!aShare) return;
  const { board, riskWarning, limits, historicalLimits, sector, dragonTiger, unlocks, settlement } = aShare;
  text("ashare-board", riskWarning ? `${board} · 风险警示情景` : `${board} · 模拟样本`);
  text("limit-rate", `±${limits.rate}%`);
  text("limit-up", formatPrice.format(limits.up));
  text("limit-down", formatPrice.format(limits.down));
  byId("historical-limits").hidden = !historicalLimits;
  if (historicalLimits) {
    text("historical-limits", `旧规则 ±${historicalLimits.rate}% 对照 · 涨停 ${formatPrice.format(historicalLimits.up)}，跌停 ${formatPrice.format(historicalLimits.down)}。`);
  }
  text("sector-label", `${sector.name} · ${sector.stage}`);
  text("sector-rank", `${sector.rank} / ${sector.total}`);
  byId("sector-rank").title = `上一比较期为第 ${sector.previousRank} 名`;
  text("sector-change", `${signedNumber(sector.recent, 2)}%`);
  byId("sector-change").className = tone(sector.recent);
  text("seat-net", `模拟净额 ${signedNumber(dragonTiger.net, 2)} 百万元`);
  byId("seat-net").className = `market-highlight ${tone(dragonTiger.net)}`;
  text("seat-date", `${dragonTiger.date} · 金额单位为百万元`);
  byId("seat-rows").replaceChildren(...dragonTiger.seats.map(({ name, buy, sell, net }) =>
    tableRow(name, formatPrice.format(buy), formatPrice.format(sell), signedNumber(net, 2))));
  byId("unlock-rows").replaceChildren(...unlocks.map(({ date, sharePercent }) =>
    tableRow(date, `${formatPrice.format(sharePercent)}%`)));
  text("settlement", settlement);
}

function updateChart() {
  points = quote?.history.slice(-days) ?? [];
  highlighted = null;
  if (points.length) {
    const first = points[0];
    const last = points.at(-1);
    text("chart-summary", `共 ${points.length} 个交易日，${first.date} 至 ${last.date}。末日收盘价 ${formatPrice.format(last.close)} ${quote.currency}。`);
    text("chart-window", `${first.date} 至 ${last.date} · ${points.length} 根日线`);
  } else {
    text("chart-summary", "");
    text("chart-window", "");
  }
  byId("chart-window").hidden = quote?.source !== "public" || !points.length;
  const empty = byId("chart-empty");
  empty.textContent = "暂无可用走势数据";
  empty.hidden = !quote || !!points.length;
  drawChart();
}

function drawCandles(context, x, y, chartWidth) {
  const bodyWidth = Math.max(1, Math.min(12, chartWidth / Math.max(points.length, 2) * .67));
  const [upColor, downColor] = quote.currency === "CNY" ? ["#fd9ba8", "#64e6b2"] : ["#64e6b2", "#fd9ba8"];
  for (const [index, point] of points.entries()) {
    const center = x(index);
    const top = y(Math.max(point.open, point.close));
    const height = Math.max(1, y(Math.min(point.open, point.close)) - top);
    const color = point.close >= point.open ? upColor : downColor;
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(center, y(point.high));
    context.lineTo(center, y(point.low));
    context.stroke();
    context.fillRect(center - bodyWidth / 2, top, bodyWidth, height);
  }
}

function drawMockLine(context, x, y, top, bottom, left, right, color) {
  const fill = context.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, quote.change < 0 ? "#fd9ba83d" : "#64e6b240");
  fill.addColorStop(1, "#10192700");
  const line = new Path2D();
  points.forEach((point, index) => {
    if (index === 0) line.moveTo(x(index), y(point.close));
    else line.lineTo(x(index), y(point.close));
  });
  const area = new Path2D(line);
  area.lineTo(right, bottom);
  area.lineTo(left, bottom);
  area.closePath();
  context.fillStyle = fill;
  context.fill(area);
  context.strokeStyle = color;
  context.lineWidth = 2.3;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.stroke(line);
}

function pointDescription(point) {
  const close = formatPrice.format(point.close);
  if (quote.source !== "public") return `${point.date} · 收盘 ${close} ${quote.currency}`;
  return `${point.date} · ${quote.currency}\n开 ${formatPrice.format(point.open)}  高 ${formatPrice.format(point.high)}\n低 ${formatPrice.format(point.low)}  收 ${close}`;
}

function drawChart() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const context = canvas.getContext("2d");
  if (!width || !height || !context) return;
  const scale = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  tooltip.hidden = true;
  if (!points.length) return;

  const left = 6;
  const top = 12;
  const stepCount = 4;
  const bottom = height - 27;
  const candles = quote.source === "public";
  const min = Math.min(...points.map((point) => candles ? point.low : point.close));
  const max = Math.max(...points.map((point) => candles ? point.high : point.close));
  const span = Math.max(max - min, max * .012);
  const step = span / stepCount;
  const low = min - step * .5;
  const high = max + step * .5;
  const label = (value) => formatPrice.format(value);
  context.font = "11px Consolas, monospace";
  const right = width - Math.ceil(context.measureText(label(high)).width) - 12;
  plot = { left, right };
  const x = candles
    ? (index) => left + (index + .5) / points.length * (right - left)
    : (index) => left + index / Math.max(1, points.length - 1) * (right - left);
  const y = (value) => top + (high - value) / (high - low) * (bottom - top);
  const lineColor = quote.change < 0 ? "#fd9ba8" : "#64e6b2";
  context.textBaseline = "middle";
  context.textAlign = "left";
  context.fillStyle = "#a1aec3";
  context.strokeStyle = "#29384c";
  context.setLineDash([3, 4]);

  for (let tick = 0; tick <= stepCount; tick++) {
    const value = high - (high - low) * tick / stepCount;
    const axisY = y(value);
    context.beginPath();
    context.moveTo(left, axisY);
    context.lineTo(right, axisY);
    context.stroke();
    context.fillText(label(value), right + 8, axisY);
  }
  context.setLineDash([]);

  const tickTotal = Math.min(points.length, width < 390 ? 3 : 6);
  for (let tick = 0; tick < tickTotal; tick++) {
    const index = Math.round(tick * (points.length - 1) / Math.max(1, tickTotal - 1));
    context.textAlign = tick === 0 ? "left" : tick === tickTotal - 1 ? "right" : "center";
    context.fillText(points[index].date.slice(5).replace("-", "/"), x(index), height - 10);
  }

  if (candles) drawCandles(context, x, y, right - left);
  else drawMockLine(context, x, y, top, bottom, left, right, lineColor);

  const index = highlighted ?? points.length - 1;
  const point = points[index];
  const pointX = x(index);
  const pointY = y(point.close);
  if (highlighted !== null) {
    context.strokeStyle = "#638099";
    context.lineWidth = 1;
    context.setLineDash([4, 4]);
    context.beginPath();
    context.moveTo(pointX, top);
    context.lineTo(pointX, bottom);
    context.stroke();
    tooltip.textContent = pointDescription(point);
    tooltip.hidden = false;
    tooltip.style.left = `${Math.max(0, Math.min(pointX + 8, width - tooltip.offsetWidth))}px`;
    tooltip.style.top = `${Math.max(0, pointY - tooltip.offsetHeight - 8)}px`;
  }
  if (candles) return;
  context.beginPath();
  context.arc(pointX, pointY, 3.6, 0, Math.PI * 2);
  context.fillStyle = lineColor;
  context.fill();
}

function clearHighlight() {
  highlighted = null;
  chartLive.textContent = "";
  drawChart();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  query(input.value);
});
input.addEventListener("input", clearFeedback);
for (const button of quickPicks) button.addEventListener("click", () => query(button.dataset.symbol));
for (const button of modes) button.addEventListener("click", () => selectMode(button.dataset.mode));
for (const button of ranges) {
  button.addEventListener("click", () => {
    days = Number(button.dataset.range);
    for (const item of ranges) item.setAttribute("aria-pressed", String(item === button));
    updateChart();
  });
}

canvas.addEventListener("pointermove", (event) => {
  if (!plot || !points.length) return;
  const ratio = (event.clientX - canvas.getBoundingClientRect().left - plot.left) / (plot.right - plot.left);
  highlighted = Math.round(Math.min(1, Math.max(0, ratio)) * (points.length - 1));
  drawChart();
});
canvas.addEventListener("pointerleave", clearHighlight);
canvas.addEventListener("blur", clearHighlight);
canvas.addEventListener("keydown", (event) => {
  if (!points.length || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  const last = points.length - 1;
  const direction = event.key === "ArrowLeft" ? -1 : 1;
  highlighted = highlighted === null ? last : Math.max(0, Math.min(last, highlighted + direction));
  const point = points[highlighted];
  chartLive.textContent = pointDescription(point);
  drawChart();
});

new ResizeObserver(drawChart).observe(canvas);
selectMode("public");
