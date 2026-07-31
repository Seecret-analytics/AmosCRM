/**
 * customers.js — логика страницы Customer list.
 * Карточная сетка 3×N, переключение Person/Group,
 * живой поиск, пагинация, создание/редактирование/удаление.
 */
import { customersFullApi } from "./api.js";

// ── состояние ─────────────────────────────────────────────────────────────────
const S = {
  page: 1, pageSize: 9, totalPages: 1,
  search: "", group: null,
  viewMode: "person",   // "person" | "group"
  editingId: null,      // null = создание, number = редактирование
};

const GROUPS = ["Lead", "In Progress", "On Hold", "Closed"];

const GROUP_CSS = {
  "lead":        "g-lead",
  "in progress": "g-progress",
  "on hold":     "g-hold",
  "closed":      "g-closed",
};

function groupCss(g) {
  return GROUP_CSS[(g || "").toLowerCase()] || "g-lead";
}

// ── DOM ───────────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

// ── утилиты ───────────────────────────────────────────────────────────────────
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

// ── загрузка и рендер карточек ────────────────────────────────────────────────
async function loadCustomers() {
  const grid = $("customers-grid");
  grid.style.opacity = "0.5";
  try {
    const data = await customersFullApi.getList({
      search:    S.search,
      group:     S.group,
      page:      S.page,
      page_size: S.pageSize,
    });

    S.totalPages = data.total_pages;
    $("page-info").textContent = `${data.page} of ${data.total_pages}`;
    $("page-input").value      = data.page;
    $("btn-prev").disabled     = data.page <= 1;
    $("btn-next").disabled     = data.page >= data.total_pages;

    renderGrid(data.items);
  } catch(e) {
    grid.innerHTML = `<div class="grid-error">⚠ ${esc(e.message)}</div>`;
  } finally {
    grid.style.opacity = "1";
  }
}

function renderGrid(customers) {
  const grid = $("customers-grid");
  if (!customers.length) {
    grid.innerHTML = `<div class="grid-empty">Клиенты не найдены</div>`;
    return;
  }

  // В режиме Group — группируем по полю group
  if (S.viewMode === "group") {
    const groups = {};
    customers.forEach(c => {
      const g = c.group || "Без группы";
      if (!groups[g]) groups[g] = [];
      groups[g].push(c);
    });

    grid.innerHTML = Object.entries(groups).map(([g, list]) => `
      <div class="group-section">
        <div class="group-label">
          <span class="group-badge ${groupCss(g)}">${esc(g)}</span>
          <span class="group-count">${list.length} клиент${list.length===1?"":"а/ов"}</span>
        </div>
        <div class="group-cards">
          ${list.map(c => cardHtml(c)).join("")}
        </div>
      </div>`).join("");
  } else {
    grid.innerHTML = `<div class="cards-grid">${customers.map(c => cardHtml(c)).join("")}</div>`;
  }

  // Вешаем события
  grid.querySelectorAll(".card-open-btn").forEach(btn => {
    btn.addEventListener("click", () => openView(Number(btn.dataset.id)));
  });
  grid.querySelectorAll(".card-delete-btn").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      deleteCustomer(Number(btn.dataset.id));
    });
  });
}

function cardHtml(c) {
  const initials = (c.full_name || "?")
    .split(" ").slice(0,2).map(w => w[0]?.toUpperCase() || "").join("");
  const g = c.group || "Lead";
  return `
    <div class="customer-card">
      <button class="card-open-btn" data-id="${c.id}" title="Открыть"></button>
      <div class="card-arrow">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/>
        </svg>
      </div>
      <div class="card-avatar">${initials}</div>
      <div class="card-name">${esc(c.full_name)}</div>
      <div class="card-info">phone: ${esc(c.phone || "—")}</div>
      <div class="card-info">e-mail: ${esc(c.email || "—")}</div>
      ${c.country_name ? `<div class="card-info">country: ${esc(c.country_name)}</div>` : ""}
      <div class="card-footer">
        <span class="card-group-label">Group:</span>
        <span class="card-group-badge ${groupCss(g)}">${esc(g)}</span>
        <button class="card-delete-btn icon-btn" data-id="${c.id}" title="Удалить">✕</button>
      </div>
    </div>`;
}

// ── удаление ──────────────────────────────────────────────────────────────────
async function deleteCustomer(id) {
  if (!confirm("Удалить клиента?")) return;
  try {
    await customersFullApi.delete(id);
    toast("Клиент удалён");
    loadCustomers();
  } catch(e) { toast(e.message, true); }
}

// ══════════════════════════════════════════════════════════════════════════════
// МОДАЛКА ПРОСМОТРА / РЕДАКТИРОВАНИЯ
// ══════════════════════════════════════════════════════════════════════════════

async function openView(id) {
  S.editingId = id;
  const overlay = $("view-overlay");
  const body    = $("view-body");
  body.innerHTML = `<div class="view-loading">Загрузка...</div>`;
  overlay.classList.add("open");

  try {
    const c = await customersFullApi.getOne(id);
    body.innerHTML = viewHtml(c);
    $("view-edit-btn").addEventListener("click", () => openEdit(c));
  } catch(e) {
    body.innerHTML = `<div class="view-error">Ошибка: ${esc(e.message)}</div>`;
  }
}

function viewHtml(c) {
  const g = c.group || "—";
  return `
    <div class="view-avatar-row">
      <div class="view-avatar">${(c.full_name||"?").split(" ").slice(0,2).map(w=>w[0]?.toUpperCase()||"").join("")}</div>
      <div>
        <div class="view-name">${esc(c.full_name)}</div>
        <span class="card-group-badge ${groupCss(g)}">${esc(g)}</span>
      </div>
    </div>
    <div class="view-fields">
      <div class="view-field"><span class="vl">Телефон</span><span class="vv">${esc(c.phone||"—")}</span></div>
      <div class="view-field"><span class="vl">E-mail</span><span class="vv">${esc(c.email||"—")}</span></div>
      <div class="view-field"><span class="vl">Страна</span><span class="vv">${esc(c.country_name||"—")}</span></div>
      <div class="view-field"><span class="vl">Создан</span><span class="vv">${c.created_at ? new Date(c.created_at).toLocaleDateString("ru-RU") : "—"}</span></div>
    </div>
    <div class="view-actions">
      <button class="btn-edit" id="view-edit-btn">✎ Редактировать</button>
    </div>`;
}

// ══════════════════════════════════════════════════════════════════════════════
// МОДАЛКА СОЗДАНИЯ / РЕДАКТИРОВАНИЯ
// ══════════════════════════════════════════════════════════════════════════════

function openCreate() {
  S.editingId = null;
  fillForm(null);
  $("form-title").textContent = "Новый клиент";
  $("form-overlay").classList.add("open");
  setTimeout(() => $("f-fullname").focus(), 100);
}

function openEdit(c) {
  $("view-overlay").classList.remove("open");
  S.editingId = c.id;
  fillForm(c);
  $("form-title").textContent = "Редактировать клиента";
  $("form-overlay").classList.add("open");
  setTimeout(() => $("f-fullname").focus(), 100);
}

function fillForm(c) {
  $("f-fullname").value = c?.full_name || "";
  $("f-phone").value    = c?.phone     || "";
  $("f-email").value    = c?.email     || "";
  $("f-group").value    = c?.group     || GROUPS[0];
}

$("add-btn").addEventListener("click", openCreate);
$("form-cancel").addEventListener("click", () => $("form-overlay").classList.remove("open"));
$("form-close-x").addEventListener("click", () => $("form-overlay").classList.remove("open"));
$("form-overlay").addEventListener("click", e => {
  if (e.target === $("form-overlay")) $("form-overlay").classList.remove("open");
});
$("view-close").addEventListener("click",  () => $("view-overlay").classList.remove("open"));
$("view-overlay").addEventListener("click", e => {
  if (e.target === $("view-overlay")) $("view-overlay").classList.remove("open");
});

$("form-save").addEventListener("click", async () => {
  const fullname = $("f-fullname").value.trim();
  if (!fullname) { toast("Введите имя клиента", true); return; }

  const payload = {
    full_name: fullname,
    phone:     $("f-phone").value.trim() || null,
    email:     $("f-email").value.trim() || null,
    group:     $("f-group").value        || null,
  };

  $("form-save").textContent = "Сохраняю...";
  $("form-save").disabled    = true;
  try {
    if (S.editingId) {
      await customersFullApi.update(S.editingId, payload);
      toast("Клиент обновлён ✓");
    } else {
      await customersFullApi.create(payload);
      toast("Клиент создан ✓");
    }
    $("form-overlay").classList.remove("open");
    loadCustomers();
  } catch(e) {
    toast(e.message, true);
    $("form-save").disabled = false;
  } finally {
    $("form-save").textContent = "Сохранить";
  }
});

// ── поиск / режим отображения / пагинация ────────────────────────────────────
$("search-input").addEventListener("input", debounce(e => {
  S.search = e.target.value.trim(); S.page = 1; loadCustomers();
}, 400));

// Person / Group переключатель
$("tab-person").addEventListener("click", () => {
  S.viewMode = "person"; S.group = null; S.page = 1;
  $("tab-person").classList.add("active");
  $("tab-group").classList.remove("active");
  loadCustomers();
});
$("tab-group").addEventListener("click", () => {
  S.viewMode = "group"; S.group = null; S.page = 1;
  $("tab-group").classList.add("active");
  $("tab-person").classList.remove("active");
  loadCustomers();
});

$("btn-prev").addEventListener("click", () => {
  if (S.page > 1) { S.page--; loadCustomers(); }
});
$("btn-next").addEventListener("click", () => {
  if (S.page < S.totalPages) { S.page++; loadCustomers(); }
});
$("page-input").addEventListener("change", () => {
  const p = parseInt($("page-input").value);
  if (p >= 1 && p <= S.totalPages) { S.page = p; loadCustomers(); }
});

// ── старт ─────────────────────────────────────────────────────────────────────
loadCustomers();
