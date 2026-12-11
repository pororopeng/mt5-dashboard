const $ = (sel) => document.querySelector(sel);

const fmtInt = (n) => Number(n).toLocaleString("zh-CN");
const fmtPct = (v, d = 2) => (v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(d) + "%");
const fmtUsd = (v) => {
  if (v == null) return "—";
  const s = Math.abs(v).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? "-" : v > 0 ? "+" : "") + "$" + s;
};
const money = (v, cur) => {
  if (v == null) return "—";
  const s = Number(v).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cur === "USD" ? "$" + s : s + " " + (cur || "");
};
const fmtPrice = (v) => (v == null ? "—" : Number(v).toFixed(3).replace(/0+$/, "").replace(/\.$/, ""));
const fmtVol = (v) => (v == null ? "—" : Number(v).toFixed(2));
const fmtHold = (m) => {
  if (m == null) return "—";
  if (m < 1) return Math.round(m * 60) + "s";
  if (m < 60) return m.toFixed(m < 10 ? 1 : 0) + "m";
  return (m / 60).toFixed(1) + "h";
};
const shortTime = (s) => (s ? s.slice(5, 16) : "—");
const signCls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const charts = {};
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let lastKey = null;
let prev = {};

function animateNumber(el, from, to, fmt) {
  if (to == null || !isFinite(to)) { el.textContent = fmt ? fmt(to) : "—"; return; }
  if (reduceMotion || from == null || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const dur = 700;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderHeader(d) {
  const a = d.account || {};
  const badge = $("#acctBadge");
  badge.textContent = a.type === "real" ? "LIVE 实盘" : "DEMO 模拟验证";
  badge.className = "badge" + (a.type === "real" ? " real" : "");
  $("#serverInfo").textContent = [a.server, a.broker].filter(Boolean).join(" · ") || "—";
  $("#leverage").textContent = `${a.currency || ""} · 杠杆 1:${a.leverage || "—"}`;
  $("#genTime").textContent = d.generated_at || "—";

  const fmtCu = (v) => money(v, a.currency);
  animateNumber($("#equity"), prev.equity ?? a.equity * 0.97, a.equity, fmtCu);
  animateNumber($("#balance"), prev.balance ?? a.balance * 0.97, a.balance, fmtCu);
  prev = { ...prev, equity: a.equity, balance: a.balance };
}

function renderTicker(d) {
  const m = d.metrics || {};
  const pos = (d.positions || []).length;
  const items = [
    ["累计收益", fmtPct(m.return_pct), signCls(m.return_pct)],
    ["最大回撤", m.max_drawdown_pct == null ? "—" : m.max_drawdown_pct.toFixed(2) + "%", "neg"],
    ["胜率", m.win_rate == null ? "—" : m.win_rate.toFixed(2) + "%", ""],
    ["盈亏比", m.profit_factor == null ? "—" : m.profit_factor.toFixed(2), m.profit_factor != null && m.profit_factor < 1 ? "neg" : "pos"],
    ["平均持仓", fmtHold(m.avg_hold_min), ""],
    ["最大连亏", `${m.max_consec_losses ?? "—"} 笔`, "neg"],
    ["成交", `${fmtInt(m.trades || 0)} 笔`, ""],
    ["持仓", `${pos} 个`, "gold"],
  ];
  const html = items
    .map(([k, v, cls]) => `<span class="tk"><span class="tk-k">${esc(k)}</span><span class="tk-v ${cls}">${esc(v)}</span></span>`)
    .join("");
  const half = `<div class="tk-half">${html}</div>`;
  $("#tickerTrack").innerHTML = half + half;
}

function renderInvestor(d) {
  const inv = d.investor;
  const panel = $("#investorPanel");
  if (!inv || !inv.password) { panel.hidden = true; return; }
  panel.hidden = false;
  $("#invServer").textContent = inv.server || "—";
  $("#invLogin").textContent = inv.login || "—";
  $("#invPassword").textContent = inv.password;
}

function renderCards(d) {
  const m = d.metrics || {};
  const cards = [
    ["累计收益", fmtPct(m.return_pct), `浮动 ${fmtPct(m.floating_pct, 3)}`, signCls(m.return_pct)],
    ["最大回撤", m.max_drawdown_pct == null ? "—" : m.max_drawdown_pct.toFixed(2) + "%", `当前 ${(m.drawdown_pct ?? 0).toFixed(2)}%`, "neg"],
    ["胜率", m.win_rate == null ? "—" : m.win_rate.toFixed(2) + "%", `${fmtInt(m.trades || 0)} 笔平仓`, ""],
    ["盈亏比", m.profit_factor == null ? "—" : m.profit_factor.toFixed(2), "盈利总额 / 亏损总额", m.profit_factor != null && m.profit_factor < 1 ? "neg" : "pos"],
    ["平均盈利", fmtUsd(m.avg_win), `平均亏损 ${fmtUsd(m.avg_loss)}`, "pos"],
    ["最大连亏", `${m.max_consec_losses ?? "—"} 笔`, `最大连盈 ${m.max_consec_wins ?? "—"} 笔`, "neg"],
    ["平均持仓", fmtHold(m.avg_hold_min), `最大单笔 ${fmtUsd(m.largest_loss)}`, ""],
  ];
  $("#cards").innerHTML = cards
    .map(([k, v, s, cls]) => `<div class="card"><span class="k">${esc(k)}</span><span class="v ${cls}">${esc(v)}</span><span class="s">${esc(s)}</span></div>`)
    .join("");
}

const GRID = "rgba(217,185,106,.06)";
const TICK = "#6f6a5f";

const glowPlugin = {
  id: "goldGlow",
  beforeDatasetDraw(chart, args) {
    if (chart.config.type !== "line" || args.index !== 0) return;
    const { ctx } = chart;
    ctx.save();
    ctx.shadowColor = "rgba(52,211,153,.38)";
    ctx.shadowBlur = 16;
  },
  afterDatasetDraw(chart, args) {
    if (chart.config.type !== "line" || args.index !== 0) return;
    chart.ctx.restore();
  },
};

function shortTick(s) {
  if (typeof s !== "string") return s;
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  return s.length > 10 ? s.slice(5, 10) + " " + s.slice(11, 16) : s.slice(5);
}

function baseScale(unit) {
  const narrow = window.innerWidth < 760;
  return {
    x: {
      grid: { display: false },
      border: { display: false },
      ticks: { color: TICK, font: { size: 9.5, family: "ui-monospace, Consolas, monospace" }, maxTicksLimit: narrow ? 3 : 7, maxRotation: 0, autoSkip: true, autoSkipPadding: 16, callback(v) { return shortTick(this.getLabelForValue(v)); } },
    },
    y: {
      grid: { color: GRID },
      border: { display: false },
      ticks: { color: TICK, font: { size: 9.5, family: "ui-monospace, Consolas, monospace" }, callback: (v) => v + unit },
    },
  };
}

function tooltip(unit) {
  return {
    backgroundColor: "rgba(13,15,19,.96)",
    borderColor: "rgba(217,185,106,.35)",
    borderWidth: 1,
    titleColor: "#ece9e2",
    bodyColor: "#cbc6ba",
    padding: 10,
    cornerRadius: 3,
    displayColors: false,
    callbacks: { label: (c) => `${c.dataset.label}：${Number(c.parsed.y).toFixed(2)}${unit}` },
  };
}

function renderCharts(d) {
  const curve = d.equity_curve || [];
  const labels = curve.map((p) => p.d);
  const values = curve.map((p) => p.v);

  if (charts.equity) charts.equity.destroy();
  const eq = $("#equityChart").getContext("2d");
  const grad = eq.createLinearGradient(0, 0, 0, 340);
  grad.addColorStop(0, "rgba(52,211,153,.28)");
  grad.addColorStop(0.55, "rgba(52,211,153,.07)");
  grad.addColorStop(1, "rgba(52,211,153,0)");
  charts.equity = new Chart(eq, {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "净值", data: values, borderColor: "#34d399", backgroundColor: grad, fill: true, tension: 0.25, pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: "#fbbf24", pointHoverBorderColor: "#fbbf24", pointHitRadius: 8, borderWidth: 2 },
        { label: "入金线", data: labels.map(() => 100), borderColor: "rgba(146,141,128,.38)", borderDash: [4, 4], borderWidth: 1, pointRadius: 0, fill: false },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: reduceMotion ? false : { duration: 900, easing: "easeOutQuart" },
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false }, tooltip: tooltip("%"), goldGlow: true },
      scales: baseScale("%"),
    },
    plugins: [glowPlugin],
  });

  const monthly = d.monthly || [];
  if (charts.monthly) charts.monthly.destroy();
  charts.monthly = new Chart($("#monthlyChart"), {
    type: "bar",
    data: {
      labels: monthly.map((x) => x.m),
      datasets: [{
        label: "月度收益",
        data: monthly.map((x) => x.pct),
        backgroundColor: monthly.map((x) => (x.pct >= 0 ? "rgba(52,211,153,.75)" : "rgba(248,113,113,.72)")),
        hoverBackgroundColor: monthly.map((x) => (x.pct >= 0 ? "rgba(110,231,183,.95)" : "rgba(255,138,138,.9)")),
        borderRadius: 2,
        maxBarThickness: 44,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: reduceMotion ? false : { duration: 800, easing: "easeOutQuart" },
      plugins: { legend: { display: false }, tooltip: tooltip("%") },
      scales: baseScale("%"),
    },
  });
}

function renderDaily(d) {
  const rows = d.daily || [];
  const labels = rows.map((r) => r.d);
  const pnl = rows.map((r) => r.pnl);
  const lots = rows.map((r) => r.lots);
  const counts = rows.map((r) => r.n);

  if (charts.dailyPnl) charts.dailyPnl.destroy();
  charts.dailyPnl = new Chart($("#dailyPnlChart"), {
    type: "bar",
    data: {
      labels,
      datasets: [{
        label: "净盈亏",
        data: pnl,
        backgroundColor: pnl.map((v) => (v >= 0 ? "rgba(52,211,153,.75)" : "rgba(248,113,113,.72)")),
        hoverBackgroundColor: pnl.map((v) => (v >= 0 ? "rgba(110,231,183,.95)" : "rgba(255,138,138,.9)")),
        borderRadius: 2,
        maxBarThickness: 22,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: reduceMotion ? false : { duration: 800, easing: "easeOutQuart" },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(13,15,19,.96)",
          borderColor: "rgba(52,211,153,.35)",
          borderWidth: 1,
          titleColor: "#ece9e2",
          bodyColor: "#cbc6ba",
          padding: 10,
          cornerRadius: 3,
          displayColors: false,
          callbacks: {
            label: (c) => `净盈亏：${fmtUsd(c.parsed.y)}`,
            afterLabel: (c) => `${counts[c.dataIndex]} 笔`,
          },
        },
      },
      scales: (() => {
        const s = baseScale("");
        s.y.ticks.callback = (v) => {
          const a = Math.abs(v);
          const t = a >= 1000 ? "$" + (a / 1000).toFixed(0) + "k" : "$" + a;
          return v < 0 ? "-" + t : t;
        };
        return s;
      })(),
    },
  });

  if (charts.dailyVol) charts.dailyVol.destroy();
  const vctx = $("#dailyVolChart").getContext("2d");
  const vgrad = vctx.createLinearGradient(0, 0, 0, 240);
  vgrad.addColorStop(0, "rgba(96,165,250,.85)");
  vgrad.addColorStop(1, "rgba(96,165,250,.22)");
  charts.dailyVol = new Chart(vctx, {
    type: "bar",
    data: {
      labels,
      datasets: [{
        label: "成交手数",
        data: lots,
        backgroundColor: vgrad,
        hoverBackgroundColor: "rgba(147,197,253,.95)",
        borderRadius: 2,
        maxBarThickness: 22,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: reduceMotion ? false : { duration: 800, easing: "easeOutQuart" },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(13,15,19,.96)",
          borderColor: "rgba(96,165,250,.35)",
          borderWidth: 1,
          titleColor: "#ece9e2",
          bodyColor: "#cbc6ba",
          padding: 10,
          cornerRadius: 3,
          displayColors: false,
          callbacks: {
            label: (c) => `手数：${Number(c.parsed.y).toFixed(2)}`,
            afterLabel: (c) => `${counts[c.dataIndex]} 笔`,
          },
        },
      },
      scales: baseScale(""),
    },
  });
}

function renderPositions(d) {
  const rows = d.positions || [];
  $("#posCount").textContent = `${rows.length} 个持仓`;
  const cols = ["开仓时间", "品种", "方向", "手数", "开仓价", "现价", "浮动盈亏"];
  const head = `<thead><tr>${cols.map((c, i) => `<th${i >= 3 && i <= 6 ? ' class="num"' : ""}>${c}</th>`).join("")}</tr></thead>`;
  const body = rows.length
    ? rows
        .map(
          (p) => `<tr>
            <td class="mono muted">${shortTime(p.open_time)}</td>
            <td>${esc(p.symbol)}</td>
            <td><span class="tag ${p.side}">${p.side === "buy" ? "多" : "空"}</span></td>
            <td class="num">${fmtVol(p.volume)}</td>
            <td class="num">${fmtPrice(p.open_price)}</td>
            <td class="num">${fmtPrice(p.current)}</td>
            <td class="num ${signCls(p.pnl)}">${fmtUsd(p.pnl)}</td>
          </tr>`
        )
        .join("")
    : `<tr><td class="empty" colspan="${cols.length}">当前无持仓</td></tr>`;
  $("#posTable").innerHTML = head + `<tbody>${body}</tbody>`;
}

function renderTrades(d) {
  const rows = d.trades || [];
  const cols = ["平仓时间", "品种", "方向", "手数", "开仓价", "平仓价", "持仓", "盈亏"];
  const head = `<thead><tr>${cols.map((c, i) => `<th${i >= 3 && i <= 7 ? ' class="num"' : ""}>${c}</th>`).join("")}</tr></thead>`;
  const body = rows.length
    ? rows
        .map(
          (t) => `<tr>
            <td class="mono muted">${shortTime(t.close_time)}</td>
            <td>${esc(t.symbol)}</td>
            <td><span class="tag ${t.side}">${t.side === "buy" ? "多" : "空"}</span></td>
            <td class="num">${fmtVol(t.volume)}</td>
            <td class="num">${fmtPrice(t.open_price)}</td>
            <td class="num">${fmtPrice(t.close_price)}</td>
            <td class="num muted">${fmtHold(t.hold_min)}</td>
            <td class="num ${signCls(t.pnl)}">${fmtUsd(t.pnl)}</td>
          </tr>`
        )
        .join("")
    : `<tr><td class="empty" colspan="${cols.length}">暂无成交</td></tr>`;
  $("#tradeTable").innerHTML = head + `<tbody>${body}</tbody>`;
}

async function load() {
  try {
    const res = await fetch("data/data.json?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const d = await res.json();
    const key = JSON.stringify(d);
    if (key === lastKey) return;
    lastKey = key;
    renderHeader(d);
    renderTicker(d);
    renderInvestor(d);
    renderCards(d);
    renderCharts(d);
    renderDaily(d);
    renderPositions(d);
    renderTrades(d);
  } catch (e) {
    $("#genTime").textContent = "加载失败";
    console.error(e);
  }
}

load();
setInterval(load, 60000);

document.addEventListener("click", async (e) => {
  const btn = e.target.closest(".copy");
  if (!btn) return;
  const el = document.getElementById(btn.dataset.copy);
  if (!el) return;
  try {
    await navigator.clipboard.writeText(el.textContent.trim());
    btn.textContent = "已复制";
    setTimeout(() => (btn.textContent = "复制"), 1500);
  } catch {
    btn.textContent = "请手动选择";
  }
});
