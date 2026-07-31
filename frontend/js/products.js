/**
 * products.js — логика страницы Product list.
 *
 * Функционал:
 *  - 4 карточки статистики (обновляются при любом изменении)
 *  - Таблица товаров с чекбоксами
 *  - Выбор нескольких строк → Delete выбранных
 *  - Edit Info — редактирование выбранного товара
 *  - Поиск, сортировка, пагинация
 *  - Создание нового товара
 */
import { productsFullApi } from "./api.js";

// ── состояние ─────────────────────────────────────────────────────────────────
const S = {
  page: 1, pageSize: 10, totalPages: 1,
  search: "", sort: "name_asc",
  selected: new Set(),   // id выбранных товаров (чекбоксы)
  editingId: null,
};

const $ = id => document.getElementById(id);

// ── утилиты ───────────────────────────────────────────────────────────────────
const fmt = {
  money: n => n == null ? "—"
    : Number(n).toLocaleString("ru-RU", { minimumFractionDigits:2, maximumFractionDigits:2 }) + " р.",
  date: s => s ? new Date(s).toLocaleDateString("ru-RU") : "—",
  big:  n => Number(n).toLocaleString("ru-RU"),
};

function esc(s) {
  return String(s ?? "")
    .replace(/&/g,"&amp;").replace(/</g,"&lt;")
    .replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function toast(msg, err = false) {
  const el = $("toast");
  el.textContent = msg;
  el.className = "toast" + (err ? " error" : "") + " show";
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 3200);
}

function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

function statusCss(s) {
  switch((s||"").toLowerCase()) {
    case "in stock":     return "st-instock";
    case "out of stock": return "st-outofstock";
    case "restock":      return "st-restock";
    default:             return "st-restock";
  }
}

// ── карточки статистики ───────────────────────────────────────────────────────
async function loadStats() {
  try {
    const s = await productsFullApi.getStats();

    $("stat-total").textContent   = fmt.big(s.total_count);
    $("stat-revenue").textContent = fmt.money(s.revenue);
    $("stat-sold").textContent    = fmt.big(s.sold);
    $("stat-avg").textContent     = fmt.big(s.avg_weekly);

    function badge(id, val, isCount = false) {
      const el = $(id);
      if (isCount) {
        el.textContent = (val > 0 ? "+" : "") + val + " product";
        el.className = "stat-badge " + (val >= 0 ? "positive" : "negative");
      } else {
        el.textContent = (val >= 0 ? "+" : "") + val + "%";
        el.className = "stat-badge " + (val >= 0 ? "positive" : "negative");
      }
    }
    badge("badge-total",   s.total_change,       true);
    badge("badge-revenue", s.revenue_change,      true);
    badge("badge-sold",    s.sold_change,         false);
    badge("badge-avg",     s.avg_weekly_change,   false);
  } catch(e) {
    console.warn("Stats error:", e.message);
  }
}

// ── таблица товаров ───────────────────────────────────────────────────────────
async function loadProducts() {
  const tbody = $("products-tbody");
  tbody.style.opacity = "0.5";
  try {
    const data = await productsFullApi.getList({
      search: S.search, sort: S.sort,
      page: S.page, page_size: S.pageSize,
    });
    S.totalPages = data.total_pages;
    $("page-info").textContent = `${data.page} of ${data.total_pages}`;
    $("page-input").value      = data.page;
    $("btn-prev").disabled     = data.page <= 1;
    $("btn-next").disabled     = data.page >= data.total_pages;
    $("btn-next2").disabled    = data.page >= data.total_pages;

    renderTable(data.items);
    updateToolbarButtons();
  } catch(e) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">
      ⚠ ${esc(e.message)}
    </td></tr>`;
  } finally {
    tbody.style.opacity = "1";
  }
}

function renderTable(products) {
  const tbody = $("products-tbody");
  if (!products.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Товары не найдены</td></tr>`;
    return;
  }

  tbody.innerHTML = products.map(p => {
    const checked  = S.selected.has(p.id);
    const ds       = p.display_status || "—";
    return `
      <tr class="${checked ? "row-selected" : ""}" data-id="${p.id}">
        <td class="td-check">
          <label class="checkbox-wrap">
            <input type="checkbox" class="row-checkbox" data-id="${p.id}"
                   ${checked ? "checked" : ""}>
            <span class="checkmark"></span>
          </label>
        </td>
        <td class="td-name" title="${esc(p.name)}">${esc(p.name)}</td>
        <td>${fmt.money(p.price)}</td>
        <td>${fmt.money(p.revenue)}</td>
        <td>${p.reserved}</td>
        <td>${p.stock}</td>
        <td>
          <span class="status-badge ${statusCss(ds)}">${esc(ds)}</span>
        </td>
      </tr>`;
  }).join("");

  // Чекбоксы
  tbody.querySelectorAll(".row-checkbox").forEach(cb => {
    cb.addEventListener("change", () => {
      const id = Number(cb.dataset.id);
      if (cb.checked) S.selected.add(id);
      else            S.selected.delete(id);
      cb.closest("tr").classList.toggle("row-selected", cb.checked);
      updateToolbarButtons();
    });
  });

  // Чекбокс «выбрать всё»
  const cbAll = $("cb-all");
  cbAll.checked       = false;
  cbAll.indeterminate = false;
}

// ── чекбокс «все» в заголовке ─────────────────────────────────────────────────
$("cb-all").addEventListener("change", () => {
  const checked = $("cb-all").checked;
  $("products-tbody").querySelectorAll(".row-checkbox").forEach(cb => {
    cb.checked = checked;
    const id   = Number(cb.dataset.id);
    if (checked) S.selected.add(id);
    else         S.selected.delete(id);
    cb.closest("tr").classList.toggle("row-selected", checked);
  });
  updateToolbarButtons();
});

function updateToolbarButtons() {
  const n = S.selected.size;
  $("delete-btn").disabled  = n === 0;
  $("edit-btn").disabled    = n !== 1;
  if (n > 0) {
    $("delete-btn").textContent = `🗑 Delete (${n})`;
  } else {
    $("delete-btn").textContent = "🗑 Delete";
  }
}

// ── удаление выбранных ────────────────────────────────────────────────────────
$("delete-btn").addEventListener("click", async () => {
  if (!S.selected.size) return;
  if (!confirm(`Удалить ${S.selected.size} товар(а/ов)?`)) return;
  try {
    await productsFullApi.deleteMany([...S.selected]);
    S.selected.clear();
    toast("Товар(ы) удалены");
    loadProducts(); loadStats();
  } catch(e) { toast(e.message, true); }
});

// ── редактирование выбранного ─────────────────────────────────────────────────
$("edit-btn").addEventListener("click", async () => {
  if (S.selected.size !== 1) return;
  const id = [...S.selected][0];
  try {
    const p = await productsFullApi.getOne(id);
    openForm(p);
  } catch(e) { toast(e.message, true); }
});

// ══════════════════════════════════════════════════════════════════════════════
// МОДАЛКА СОЗДАНИЯ / РЕДАКТИРОВАНИЯ
// ══════════════════════════════════════════════════════════════════════════════
function openForm(p = null) {
  S.editingId = p?.id ?? null;
  $("form-title").textContent = p ? "Редактировать товар" : "Новый товар";
  $("f-name").value  = p?.name  ?? "";
  $("f-price").value = p?.price ?? "";
  $("form-overlay").classList.add("open");
  setTimeout(() => $("f-name").focus(), 100);
}

$("add-btn").addEventListener("click", () => openForm(null));

[$("form-cancel"), $("form-close-x")].forEach(btn => {
  btn?.addEventListener("click", () => $("form-overlay").classList.remove("open"));
});
$("form-overlay").addEventListener("click", e => {
  if (e.target === $("form-overlay")) $("form-overlay").classList.remove("open");
});

$("form-save").addEventListener("click", async () => {
  const name  = $("f-name").value.trim();
  const price = parseFloat($("f-price").value);
  if (!name)        { toast("Введите название товара", true); return; }
  if (isNaN(price)) { toast("Введите корректную цену", true); return; }

  const payload = { name, price };

  $("form-save").textContent = "Сохраняю...";
  $("form-save").disabled    = true;
  try {
    if (S.editingId) {
      await productsFullApi.update(S.editingId, payload);
      toast("Товар обновлён ✓");
    } else {
      await productsFullApi.create(payload);
      toast("Товар создан ✓");
    }
    $("form-overlay").classList.remove("open");
    S.selected.clear();
    loadProducts(); loadStats();
  } catch(e) {
    toast(e.message, true);
    $("form-save").disabled = false;
  } finally {
    $("form-save").textContent = "Сохранить";
  }
});

// ── поиск / сортировка ───────────────────────────────────────────────────────
$("search-input").addEventListener("input", debounce(e => {
  S.search = e.target.value.trim(); S.page = 1; loadProducts();
}, 400));

const SORTS = [
  { key:"name_asc",   label:"По названию A→Z" },
  { key:"name_desc",  label:"По названию Z→A" },
  { key:"price_asc",  label:"По цене ↑" },
  { key:"price_desc", label:"По цене ↓" },
  { key:"newest",     label:"Сначала новые" },
];
let si = 0;
$("sort-btn").addEventListener("click", () => {
  si = (si + 1) % SORTS.length;
  S.sort = SORTS[si].key;
  $("sort-btn").textContent = "↕ Sort: " + SORTS[si].label;
  S.page = 1; loadProducts();
});

// ── пагинация ─────────────────────────────────────────────────────────────────
$("btn-prev").addEventListener("click",  () => { if (S.page > 1)           { S.page--; loadProducts(); } });
$("btn-next").addEventListener("click",  () => { if (S.page < S.totalPages){ S.page++; loadProducts(); } });
$("btn-next2").addEventListener("click", () => { if (S.page < S.totalPages){ S.page++; loadProducts(); } });
$("page-input").addEventListener("change", () => {
  const p = parseInt($("page-input").value);
  if (p >= 1 && p <= S.totalPages) { S.page = p; loadProducts(); }
});

// ── старт ─────────────────────────────────────────────────────────────────────
(async () => {
  await loadStats();
  await loadProducts();
})();
