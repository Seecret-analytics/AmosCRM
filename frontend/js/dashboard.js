/**
 * dashboard.js — логика страницы Dashboard.
 *
 * Графики рисуются на <canvas> без внешних библиотек.
 * Данные: 6 KPI-плашек, линейный график заказов за 30 дней,
 *         столбчатый график выручки за 6 месяцев,
 *         топ-5 товаров, пончик по статусам.
 */
import { dashboardApi } from "./api.js";

const $ = id => document.getElementById(id);

// ── Тема (CSS-переменные → JS) ────────────────────────────────────────────────
const CSS = getComputedStyle(document.documentElement);
const T = {
  accent:     "#C97537",
  teal:       "#4A9E8E",
  green:      "#3ecf8e",
  yellow:     "#B8A84A",
  orange:     "#C97A5A",
  muted:      "rgba(212,201,168,0.35)",
  text:       "rgba(212,201,168,0.7)",
  gridLine:   "rgba(255,255,255,0.06)",
  cardBg:     "#2d3d34",
};

// Цвета пончика
const DONUT_COLORS = ["#C97537","#4A9E8E","#B8A84A","#C97A5A","#3ecf8e","#60a5fa","#f87171"];

// ── Форматирование ────────────────────────────────────────────────────────────
const fmt = {
  money: n => Number(n).toLocaleString("ru-RU",
    { minimumFractionDigits:0, maximumFractionDigits:0 }) + " р.",
  big:   n => Number(n).toLocaleString("ru-RU"),
  short: n => {
    if (n >= 1_000_000) return (n/1_000_000).toFixed(1) + "M";
    if (n >= 1_000)     return (n/1_000).toFixed(0) + "K";
    return String(n);
  },
};

function toast(msg, err=false) {
  const el = $("toast");
  el.textContent = msg;
  el.className = "toast" + (err?" error":"") + " show";
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 3000);
}

// ── KPI плашки ────────────────────────────────────────────────────────────────
async function loadSummary() {
  try {
    const s = await dashboardApi.getSummary();

    $("kpi-orders").textContent     = fmt.big(s.total_orders);
    $("kpi-customers").textContent  = fmt.big(s.total_customers);
    $("kpi-revenue").textContent    = fmt.money(s.revenue);
    $("kpi-avgcheck").textContent   = fmt.money(s.avg_check);
    $("kpi-stock").textContent      = fmt.big(s.available_stock);
    $("kpi-active").textContent     = fmt.big(s.active_orders);

    function sub(id, val, prefix = "+") {
      const el = $(id);
      if (!el) return;
      el.textContent = prefix + fmt.big(val) + " за неделю";
      el.className   = "kpi-sub " + (val > 0 ? "positive" : "neutral");
    }
    sub("kpi-orders-sub",    s.orders_week);
    sub("kpi-customers-sub", s.customers_week);
    sub("kpi-revenue-sub",   Math.round(Number(s.revenue_week)));
  } catch(e) {
    console.warn("Summary:", e.message);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// ГРАФИКИ — чистый Canvas
// ══════════════════════════════════════════════════════════════════════════════

function dpr() { return window.devicePixelRatio || 1; }

function setupCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const r    = dpr();
  canvas.width  = rect.width  * r;
  canvas.height = rect.height * r;
  const ctx = canvas.getContext("2d");
  ctx.scale(r, r);
  return { ctx, w: rect.width, h: rect.height };
}

// ── Линейный график (заказы по дням) ─────────────────────────────────────────
async function drawOrdersLine() {
  const canvas = $("chart-orders");
  if (!canvas) return;

  let points;
  try { points = await dashboardApi.getOrdersChart(); }
  catch(e) { console.warn("Orders chart:", e.message); return; }

  const { ctx, w, h } = setupCanvas(canvas);
  const PAD = { top:20, right:20, bottom:36, left:44 };
  const cw  = w - PAD.left - PAD.right;
  const ch  = h - PAD.top  - PAD.bottom;

  const vals   = points.map(p => p.value);
  const maxVal = Math.max(...vals, 1);

  // Сетка
  ctx.strokeStyle = T.gridLine;
  ctx.lineWidth   = 1;
  const gridLines = 4;
  for (let i = 0; i <= gridLines; i++) {
    const y = PAD.top + ch - (i / gridLines) * ch;
    ctx.beginPath();
    ctx.moveTo(PAD.left, y);
    ctx.lineTo(PAD.left + cw, y);
    ctx.stroke();
    // Подпись оси Y
    ctx.fillStyle   = T.text;
    ctx.font        = "11px system-ui";
    ctx.textAlign   = "right";
    ctx.fillText(Math.round(i / gridLines * maxVal), PAD.left - 6, y + 4);
  }

  // Ось X — каждые 5 дней
  ctx.fillStyle = T.text;
  ctx.font      = "11px system-ui";
  ctx.textAlign = "center";
  points.forEach((p, i) => {
    if (i % 5 === 0) {
      const x = PAD.left + (i / (points.length - 1)) * cw;
      const d = new Date(p.label);
      ctx.fillText(`${d.getDate()}.${String(d.getMonth()+1).padStart(2,"0")}`,
        x, PAD.top + ch + 18);
    }
  });

  // Градиент под линией
  const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + ch);
  grad.addColorStop(0,   "rgba(201,117,55,0.35)");
  grad.addColorStop(1,   "rgba(201,117,55,0)");

  // Путь линии
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = PAD.left + (i / (points.length - 1)) * cw;
    const y = PAD.top  + ch - (p.value / maxVal) * ch;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });

  // Заливка
  ctx.lineTo(PAD.left + cw, PAD.top + ch);
  ctx.lineTo(PAD.left,      PAD.top + ch);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Линия
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = PAD.left + (i / (points.length - 1)) * cw;
    const y = PAD.top  + ch - (p.value / maxVal) * ch;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = T.accent;
  ctx.lineWidth   = 2.5;
  ctx.lineJoin    = "round";
  ctx.stroke();

  // Точки на ненулевых значениях
  points.forEach((p, i) => {
    if (p.value === 0) return;
    const x = PAD.left + (i / (points.length - 1)) * cw;
    const y = PAD.top  + ch - (p.value / maxVal) * ch;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = T.accent;
    ctx.fill();
  });
}

// ── Столбчатый график (выручка по месяцам) ───────────────────────────────────
async function drawRevenueBar() {
  const canvas = $("chart-revenue");
  if (!canvas) return;

  let points;
  try { points = await dashboardApi.getRevenueChart(); }
  catch(e) { console.warn("Revenue chart:", e.message); return; }

  const { ctx, w, h } = setupCanvas(canvas);
  const PAD  = { top:20, right:20, bottom:36, left:56 };
  const cw   = w - PAD.left - PAD.right;
  const ch   = h - PAD.top  - PAD.bottom;
  const n    = points.length;
  const maxV = Math.max(...points.map(p => p.value), 1);

  // Сетка
  ctx.strokeStyle = T.gridLine;
  ctx.lineWidth   = 1;
  for (let i = 0; i <= 4; i++) {
    const y = PAD.top + ch - (i / 4) * ch;
    ctx.beginPath(); ctx.moveTo(PAD.left, y); ctx.lineTo(PAD.left + cw, y); ctx.stroke();
    ctx.fillStyle = T.text;
    ctx.font      = "11px system-ui";
    ctx.textAlign = "right";
    ctx.fillText(fmt.short(Math.round(i / 4 * maxV)), PAD.left - 6, y + 4);
  }

  // Столбцы
  const barW = (cw / n) * 0.55;
  const gap  = cw / n;

  points.forEach((p, i) => {
    const bh = (p.value / maxV) * ch;
    const x  = PAD.left + i * gap + (gap - barW) / 2;
    const y  = PAD.top  + ch - bh;

    // Градиент столбца
    const g = ctx.createLinearGradient(0, y, 0, y + bh);
    g.addColorStop(0, "#4A9E8E");
    g.addColorStop(1, "rgba(74,158,142,0.4)");

    ctx.beginPath();
    ctx.roundRect(x, y, barW, bh, [4, 4, 0, 0]);
    ctx.fillStyle = g;
    ctx.fill();

    // Подпись оси X
    ctx.fillStyle = T.text;
    ctx.font      = "12px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(p.label, x + barW / 2, PAD.top + ch + 18);

    // Значение над столбцом
    if (p.value > 0) {
      ctx.fillStyle = "rgba(212,201,168,0.8)";
      ctx.font      = "11px system-ui";
      ctx.fillText(fmt.short(p.value), x + barW / 2, y - 6);
    }
  });
}

// ── Пончик (заказы по статусам) ──────────────────────────────────────────────
async function drawDonut() {
  const canvas = $("chart-donut");
  if (!canvas) return;

  let slices;
  try { slices = await dashboardApi.getOrdersByStatus(); }
  catch(e) { console.warn("Donut:", e.message); return; }

  if (!slices.length) {
    const { ctx, w, h } = setupCanvas(canvas);
    ctx.fillStyle = T.text;
    ctx.font      = "14px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("Нет данных", w/2, h/2);
    renderLegend([], "donut-legend");
    return;
  }

  const { ctx, w, h } = setupCanvas(canvas);
  const cx     = w / 2;
  const cy     = h / 2;
  const R      = Math.min(cx, cy) - 12;
  const r      = R * 0.58;   // внутренний радиус
  const total  = slices.reduce((s, sl) => s + sl.value, 0);

  let angle = -Math.PI / 2;
  slices.forEach((sl, i) => {
    const sweep = (sl.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, angle, angle + sweep);
    ctx.closePath();
    ctx.fillStyle = DONUT_COLORS[i % DONUT_COLORS.length];
    ctx.fill();
    angle += sweep;
  });

  // Вырез (белый круг = "пончик")
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = T.cardBg;
  ctx.fill();

  // Цифра в центре
  ctx.fillStyle = "rgba(212,201,168,0.9)";
  ctx.font      = `bold ${Math.round(R * 0.32)}px system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(fmt.big(total), cx, cy - 6);
  ctx.font      = `${Math.round(R * 0.18)}px system-ui`;
  ctx.fillStyle = T.text;
  ctx.fillText("заказов", cx, cy + R * 0.2);
  ctx.textBaseline = "alphabetic";

  // Легенда
  renderLegend(slices, "donut-legend");
}

function renderLegend(slices, containerId) {
  const el = $(containerId);
  if (!el) return;
  el.innerHTML = slices.map((sl, i) => `
    <div class="legend-item">
      <span class="legend-dot" style="background:${DONUT_COLORS[i % DONUT_COLORS.length]}"></span>
      <span class="legend-label">${sl.label}</span>
      <span class="legend-val">${sl.value} (${sl.pct}%)</span>
    </div>`).join("");
}

// ── Топ-5 товаров ─────────────────────────────────────────────────────────────
async function loadTopProducts() {
  try {
    const list = await dashboardApi.getTopProducts();
    const el   = $("top-products-list");
    if (!list.length) {
      el.innerHTML = `<div class="top-empty">Нет данных о продажах</div>`;
      return;
    }
    const maxRev = list[0]?.revenue || 1;
    el.innerHTML = list.map((p, i) => {
      const pct = Math.round(Number(p.revenue) / Number(maxRev) * 100);
      return `
        <div class="top-item">
          <div class="top-rank">${i + 1}</div>
          <div class="top-info">
            <div class="top-name" title="${p.name}">${p.name}</div>
            <div class="top-bar-wrap">
              <div class="top-bar" style="width:${pct}%"></div>
            </div>
          </div>
          <div class="top-right">
            <div class="top-revenue">${fmt.money(p.revenue)}</div>
            <div class="top-sold">${fmt.big(p.sold)} шт.</div>
          </div>
        </div>`;
    }).join("");
  } catch(e) {
    console.warn("Top products:", e.message);
  }
}

// ── Время последнего обновления ───────────────────────────────────────────────
function updateTimestamp() {
  const el = $("last-updated");
  if (el) el.textContent = "Обновлено: " + new Date().toLocaleTimeString("ru-RU");
}

// ── Кнопка обновить ───────────────────────────────────────────────────────────
$("refresh-btn")?.addEventListener("click", async () => {
  $("refresh-btn").classList.add("spinning");
  await loadAll();
  $("refresh-btn").classList.remove("spinning");
  toast("Данные обновлены");
});

// ── Запускаем всё параллельно ─────────────────────────────────────────────────
async function loadAll() {
  await Promise.allSettled([
    loadSummary(),
    drawOrdersLine(),
    drawRevenueBar(),
    drawDonut(),
    loadTopProducts(),
  ]);
  updateTimestamp();
}

// Перерисовываем графики при изменении размера окна
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    drawOrdersLine();
    drawRevenueBar();
    drawDonut();
  }, 200);
});

loadAll();