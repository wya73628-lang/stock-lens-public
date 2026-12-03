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
const ranges = [...document.querySelectorAll("[data-range]")];
const formatPrice = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatVolume = new Intl.NumberFormat("zh-CN");

let pending;
let quote;
let days = 30;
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
    const response = await fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol }),
      signal: AbortSignal.any([current.signal, AbortSignal.timeout(8000)]),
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

    quote = result;
    renderQuote();
    queryStatus.textContent = `已显示 ${quote.symbol} 的模拟行情`;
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

function renderQuote() {
  text("ticker-mark", quote.symbol[0]);
  text("company", quote.name);
  text("ticker", quote.symbol);
  text("exchange", quote.exchange);
  text("price", formatPrice.format(quote.price));
  text("currency", quote.currency);
  const sign = quote.change > 0 ? "+" : quote.change < 0 ? "−" : "";
  const change = byId("change");
  change.classList.toggle("up", quote.change > 0);
  change.classList.toggle("down", quote.change < 0);
  change.textContent = `${sign}${formatPrice.format(Math.abs(quote.change))} (${sign}${Math.abs(quote.changePercent).toFixed(2)}%)`;
  text("open", formatPrice.format(quote.open));
  text("high", formatPrice.format(quote.high));
  text("low", formatPrice.format(quote.low));
  text("previous-close", formatPrice.format(quote.previousClose));
  text("volume", formatVolume.format(quote.volume));
  text("as-of", quote.asOf);
  byId("as-of").dateTime = quote.asOf;
  for (const button of quickPicks) button.setAttribute("aria-pressed", String(button.dataset.symbol === quote.symbol));
  renderAnalysis(quote.analysis);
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
    text("chart-summary", `最近 ${days} 个样本交易日。起始收盘价 ${formatPrice.format(first.close)}，最新收盘价 ${formatPrice.format(last.close)} ${quote.currency}。`);
  }
  drawChart();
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
  const prices = points.map((point) => point.close);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(max - min, max * .012);
  const step = span / stepCount;
  const low = min - step * .5;
  const high = max + step * .5;
  const label = (value) => formatPrice.format(value);
  context.font = "11px Consolas, monospace";
  const right = width - Math.ceil(context.measureText(label(high)).width) - 12;
  plot = { left, right };
  const x = (index) => left + index / (points.length - 1) * (right - left);
  const y = (value) => top + (high - value) / (high - low) * (bottom - top);
  const lineColor = quote.change < 0 ? "#fd9ba8" : "#64e6b2";
  const fill = context.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, quote.change < 0 ? "#fd9ba83d" : "#64e6b240");
  fill.addColorStop(1, "#10192700");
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

  const tickTotal = width < 390 ? 3 : 6;
  for (let tick = 0; tick < tickTotal; tick++) {
    const index = Math.round(tick * (points.length - 1) / (tickTotal - 1));
    context.textAlign = tick === 0 ? "left" : tick === tickTotal - 1 ? "right" : "center";
    context.fillText(points[index].date.slice(5).replace("-", "/"), x(index), height - 10);
  }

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
  context.strokeStyle = lineColor;
  context.lineWidth = 2.3;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.stroke(line);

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
    tooltip.textContent = `${point.date} · ${label(point.close)} ${quote.currency}`;
    tooltip.hidden = false;
    tooltip.style.left = `${Math.max(0, Math.min(pointX + 8, width - tooltip.offsetWidth))}px`;
    tooltip.style.top = `${Math.max(0, pointY - 35)}px`;
  }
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
  chartLive.textContent = `${point.date}，${formatPrice.format(point.close)} ${quote.currency}`;
  drawChart();
});

new ResizeObserver(drawChart).observe(canvas);
query(input.value);
