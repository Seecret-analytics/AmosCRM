import { ordersApi, statusesApi, customersApi, productsApi } from "./api.js";

// ── состояние ─────────────────────────────────────────────────────────────────
const S = {
  page: 1, pageSize: 10, totalPages: 1,
  search: "", sort: "created_at_desc", statusId: null,
  statuses: [],
  // модалка создания
  selectedCustomer: null,
  cartItems: [],          // [{product, quantity}]
  // модалка просмотра
  viewOrder: null,
};

const $ = id => document.getElementById(id);

// ── утилиты ───────────────────────────────────────────────────────────────────
const fmt = {
  date(s) {
    if (!s) return "—";
    return new Date(s).toLocaleDateString("ru-RU",
      { day:"2-digit", month:"2-digit", year:"numeric" });
  },
  money(n) {
    if (n == null) return "—";
    return Number(n).toLocaleString("ru-RU",
      { minimumFractionDigits:2, maximumFractionDigits:2 }) + " р.";
  },
};

function statusCss(name = "") {
  const n = name.toLowerCase();
  if (n.includes("await") || n.includes("ожида")) return "s-awaiting";
  if (n.includes("deliver") || n.includes("доставл"))  return "s-delivered";
  if (n.includes("way") || n.includes("пути"))         return "s-onway";
  return "s-new";
}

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
  el._t = setTimeout(() => el.classList.remove("show"), 3500);
}

function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ── справочник статусов ───────────────────────────────────────────────────────
async function loadStatuses() {
  try {
    S.statuses = await statusesApi.getAll();
    $("f-status").innerHTML = S.statuses.length
      ? S.statuses.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")
      : `<option value="">— нет данных —</option>`;
  } catch(e) {
    console.error("Статусы:", e.message);
    $("f-status").innerHTML = `<option value="">— ошибка —</option>`;
  }
}

// ── карточки статистики ───────────────────────────────────────────────────────
async function loadStats() {
  try {
    const s = await ordersApi.getStats();
    $("stat-awaiting").textContent  = s.awaiting_count;
    $("stat-delivered").textContent = s.delivered_count;
    $("stat-onway").textContent     = s.on_way_count;
    function badge(id, v) {
      const el = $(id);
      el.textContent = (v >= 0 ? "+" : "") + v + "%";
      el.className = "stat-badge " + (v >= 0 ? "positive" : "negative");
    }
    badge("badge-awaiting",  s.awaiting_change);
    badge("badge-delivered", s.delivered_change);
    badge("badge-onway",     s.on_way_change);
  } catch(e) { console.warn("Статистика:", e.message); }
}

// ── таблица заказов ───────────────────────────────────────────────────────────
async function loadOrders() {
  const tbody = $("orders-tbody");
  tbody.style.opacity = "0.5";
  try {
    const data = await ordersApi.getList({
      search: S.search, sort: S.sort, status_id: S.statusId,
      page: S.page, page_size: S.pageSize,
    });
    S.totalPages = data.total_pages;
    $("page-info").textContent = `${data.page} of ${data.total_pages}`;
    $("page-input").value      = data.page;
    $("btn-prev").disabled     = data.page <= 1;
    $("btn-next").disabled     = data.page >= data.total_pages;
    $("btn-next2").disabled    = data.page >= data.total_pages;
    renderTable(data.items);
  } catch(e) {
    $("orders-tbody").innerHTML = `
      <tr><td colspan="8" class="empty-state">
        ⚠ ${esc(e.message)}<br>
        <small>Убедитесь что бэкенд запущен:<br>
        <code>cd backend && uvicorn main:app --reload</code></small>
      </td></tr>`;
  } finally { tbody.style.opacity = "1"; }
}

function renderTable(orders) {
  const tbody = $("orders-tbody");
  if (!orders.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">Заказы не найдены</td></tr>`;
    return;
  }
  tbody.innerHTML = orders.map(o => {
    const opts = S.statuses.map(s =>
      `<option value="${s.id}" ${s.id===o.status?"selected":""}>${esc(s.name)}</option>`
    ).join("");
    return `
      <tr data-id="${o.id}">
        <td><button class="link-btn view-btn" data-id="${o.id}">${esc(o.order_number)}</button></td>
        <td>${esc(o.customer_name||"—")}</td>
        <td>${fmt.money(o.total_amount)}</td>
        <td>
          <select class="status-select ${statusCss(o.status_name)}" data-order-id="${o.id}">
            ${opts||`<option value="${o.status}">${esc(o.status_name||"—")}</option>`}
          </select>
        </td>
        <td>${esc(o.payment_method||"—")}</td>
        <td>${fmt.date(o.created_at)}</td>
        <td>${fmt.date(o.order_date)}</td>
        <td>
          <button class="del-btn icon-btn" data-order-id="${o.id}" title="Удалить">✕</button>
        </td>
      </tr>`;
  }).join("");

  // События после вставки в DOM
  tbody.querySelectorAll(".status-select").forEach(sel => {
    sel.addEventListener("change", async () => {
      const id  = Number(sel.dataset.orderId);
      const val = Number(sel.value);
      const found = S.statuses.find(s => s.id === val);
      sel.className = `status-select ${statusCss(found?.name)}`;
      try {
        await ordersApi.updateStatus(id, { status: val });
        toast("Статус обновлён"); loadStats();
      } catch(e) { toast(e.message, true); loadOrders(); }
    });
  });

  tbody.querySelectorAll(".del-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (!confirm("Удалить заказ?")) return;
      try {
        await ordersApi.delete(Number(btn.dataset.orderId));
        toast("Заказ удалён"); loadOrders(); loadStats();
      } catch(e) { toast(e.message, true); }
    });
  });

  // Просмотр заказа по клику на номер
  tbody.querySelectorAll(".view-btn").forEach(btn => {
    btn.addEventListener("click", () => openViewModal(Number(btn.dataset.id)));
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// МОДАЛКА ПРОСМОТРА ЗАКАЗА
// ══════════════════════════════════════════════════════════════════════════════

async function openViewModal(orderId) {
  const overlay = $("view-modal-overlay");
  const body    = $("view-modal-body");
  body.innerHTML = `<div class="view-loading">Загрузка...</div>`;
  overlay.classList.add("open");

  try {
    const o = await ordersApi.getOne(orderId);
    const statusName = o.status_name || "—";
    const itemsHtml = o.items.length
      ? `<table class="view-items-table">
          <thead><tr>
            <th>Товар</th><th>Кол-во</th><th>Цена</th><th>Сумма</th>
          </tr></thead>
          <tbody>
            ${o.items.map(i => `
              <tr>
                <td>${esc(i.product_name || `Товар #${i.product_id}`)}</td>
                <td>${i.quantity} шт.</td>
                <td>${fmt.money(i.unit_price)}</td>
                <td>${fmt.money(Number(i.unit_price) * i.quantity)}</td>
              </tr>`).join("")}
          </tbody>
        </table>`
      : `<p class="view-no-items">Позиции не добавлены</p>`;

    body.innerHTML = `
      <div class="view-grid">
        <div class="view-field"><span class="vl">Номер заказа</span><span class="vv">${esc(o.order_number)}</span></div>
        <div class="view-field"><span class="vl">Клиент</span><span class="vv">${esc(o.customer_name||"—")}</span></div>
        <div class="view-field"><span class="vl">Статус</span>
          <span class="vv"><span class="status-badge ${statusCss(statusName)}">${esc(statusName)}</span></span>
        </div>
        <div class="view-field"><span class="vl">Оплата</span><span class="vv">${esc(o.payment_method||"—")}</span></div>
        <div class="view-field"><span class="vl">Дата заказа</span><span class="vv">${fmt.date(o.order_date)}</span></div>
        <div class="view-field"><span class="vl">Создан</span><span class="vv">${fmt.date(o.created_at)}</span></div>
        ${o.description ? `<div class="view-field full"><span class="vl">Примечание</span><span class="vv">${esc(o.description)}</span></div>` : ""}
      </div>
      <h3 class="view-section-title">Состав заказа</h3>
      ${itemsHtml}
      <div class="view-total">Итого: <strong>${fmt.money(o.total_amount)}</strong></div>`;
  } catch(e) {
    body.innerHTML = `<div class="view-error">Ошибка: ${esc(e.message)}</div>`;
  }
}

$("view-modal-close").addEventListener("click",  () => $("view-modal-overlay").classList.remove("open"));
$("view-modal-overlay").addEventListener("click", e => {
  if (e.target === $("view-modal-overlay")) $("view-modal-overlay").classList.remove("open");
});

// ══════════════════════════════════════════════════════════════════════════════
// МОДАЛКА СОЗДАНИЯ ЗАКАЗА
// ══════════════════════════════════════════════════════════════════════════════

// ── живой поиск клиента ───────────────────────────────────────────────────────
const searchCustomer = debounce(async (q) => {
  S.selectedCustomer = null;
  updateSaveBtn();
  const res = $("f-customer-result");
  if (!q.trim()) { res.className="customer-result"; res.innerHTML=""; return; }
  res.className = "customer-result visible";
  res.innerHTML = `<div class="cr-hint">Поиск...</div>`;
  try {
    const list = await customersApi.search(q);
    if (!list.length) {
      res.innerHTML = `<div class="cr-notfound">Клиент не найден — создание заказа недоступно</div>`;
      return;
    }
    res.innerHTML = list.map(c =>
      `<div class="cr-item" data-id="${c.id}" data-name="${esc(c.full_name)}">
        <span class="cr-name">${esc(c.full_name)}</span>
        ${c.email ? `<span class="cr-email">${esc(c.email)}</span>` : ""}
      </div>`).join("");
    res.querySelectorAll(".cr-item").forEach(el => {
      el.addEventListener("click", () => {
        S.selectedCustomer = { id: Number(el.dataset.id), full_name: el.dataset.name };
        $("f-customer-input").value = el.dataset.name;
        res.innerHTML = `<div class="cr-ok">✓ Выбран: <strong>${esc(el.dataset.name)}</strong></div>`;
        res.className = "customer-result visible ok";
        updateSaveBtn();
      });
    });
  } catch(e) {
    res.innerHTML = `<div class="cr-notfound">Ошибка: ${esc(e.message)}</div>`;
  }
}, 350);

$("f-customer-input").addEventListener("input", e => searchCustomer(e.target.value));

// ── живой поиск товаров ───────────────────────────────────────────────────────
const searchProduct = debounce(async (q) => {
  const res = $("f-product-result");
  if (!q.trim()) { res.className="product-search-result"; res.innerHTML=""; return; }
  res.className = "product-search-result visible";
  res.innerHTML = `<div class="cr-hint">Поиск...</div>`;
  try {
    const list = await productsApi.search(q);
    if (!list.length) {
      res.innerHTML = `<div class="cr-notfound">Товары не найдены или нет на складе</div>`;
      return;
    }
    res.innerHTML = list.map(p =>
      `<div class="cr-item product-item"
            data-id="${p.id}"
            data-name="${esc(p.name)}"
            data-price="${p.price}"
            data-available="${p.available}">
        <span class="cr-name">${esc(p.name)}</span>
        <span class="cr-meta">
          <span class="cr-price">${fmt.money(p.price)}</span>
          <span class="cr-stock ${p.available > 5 ? "ok" : "low"}">
            на складе: ${p.available} шт.
          </span>
        </span>
      </div>`).join("");

    res.querySelectorAll(".product-item").forEach(el => {
      el.addEventListener("click", () => {
        const product = {
          id:        Number(el.dataset.id),
          name:      el.dataset.name,
          price:     Number(el.dataset.price),
          available: Number(el.dataset.available),
        };
        addToCart(product);
        $("f-product-input").value = "";
        res.className = "product-search-result";
        res.innerHTML = "";
      });
    });
  } catch(e) {
    res.innerHTML = `<div class="cr-notfound">Ошибка: ${esc(e.message)}</div>`;
  }
}, 350);

$("f-product-input").addEventListener("input", e => searchProduct(e.target.value));

// ── корзина товаров в заказе ──────────────────────────────────────────────────
function addToCart(product) {
  const existing = S.cartItems.find(i => i.product.id === product.id);
  if (existing) {
    toast(`${product.name} уже добавлен. Измените количество в списке.`);
    return;
  }
  S.cartItems.push({ product, quantity: 1 });
  renderCart();
  updateSaveBtn();
}

function renderCart() {
  const el = $("f-cart");
  if (!S.cartItems.length) {
    el.innerHTML = `<div class="cart-empty">Товары не добавлены</div>`;
    return;
  }
  el.innerHTML = S.cartItems.map((item, idx) => {
    const max     = item.product.available;
    const subtotal = fmt.money(item.product.price * item.quantity);
    return `
      <div class="cart-item" data-idx="${idx}">
        <div class="cart-item-name">${esc(item.product.name)}</div>
        <div class="cart-item-controls">
          <div class="cart-qty-wrap">
            <button class="qty-btn qty-minus" data-idx="${idx}">−</button>
            <input class="qty-input" type="number"
                   value="${item.quantity}" min="1" max="${max}"
                   data-idx="${idx}" data-max="${max}">
            <button class="qty-btn qty-plus" data-idx="${idx}" data-max="${max}">+</button>
          </div>
          <span class="cart-stock">макс: ${max} шт.</span>
          <span class="cart-subtotal">${subtotal}</span>
          <button class="cart-remove icon-btn" data-idx="${idx}" title="Убрать">✕</button>
        </div>
      </div>`;
  }).join("");

  // Итог
  const total = S.cartItems.reduce((s, i) => s + i.product.price * i.quantity, 0);
  el.innerHTML += `<div class="cart-total">Итого: <strong>${fmt.money(total)}</strong></div>`;

  // Кнопки и инпуты
  el.querySelectorAll(".qty-minus").forEach(btn => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.idx);
      if (S.cartItems[i].quantity > 1) { S.cartItems[i].quantity--; renderCart(); }
    });
  });
  el.querySelectorAll(".qty-plus").forEach(btn => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.idx);
      const max = Number(btn.dataset.max);
      if (S.cartItems[i].quantity < max) { S.cartItems[i].quantity++; renderCart(); }
      else toast(`Максимум ${max} шт. на складе`, true);
    });
  });
  el.querySelectorAll(".qty-input").forEach(inp => {
    inp.addEventListener("change", () => {
      const i   = Number(inp.dataset.idx);
      const max = Number(inp.dataset.max);
      let val   = parseInt(inp.value) || 1;
      val = Math.max(1, Math.min(val, max));
      S.cartItems[i].quantity = val;
      inp.value = val;
      renderCart();
    });
  });
  el.querySelectorAll(".cart-remove").forEach(btn => {
    btn.addEventListener("click", () => {
      S.cartItems.splice(Number(btn.dataset.idx), 1);
      renderCart(); updateSaveBtn();
    });
  });
}

function updateSaveBtn() {
  $("modal-save").disabled = !S.selectedCustomer;
}

// ── открытие / закрытие модалки создания ─────────────────────────────────────
function openModal() {
  S.selectedCustomer = null;
  S.cartItems        = [];
  $("f-customer-input").value = "";
  $("f-customer-result").className = "customer-result";
  $("f-customer-result").innerHTML = "";
  $("f-product-input").value = "";
  $("f-product-result").className = "product-search-result";
  $("f-product-result").innerHTML = "";
  $("f-payment").value = "";
  $("f-date").value    = "";
  $("f-desc").value    = "";
  if (S.statuses.length) $("f-status").selectedIndex = 0;
  renderCart();
  updateSaveBtn();
  $("modal-overlay").classList.add("open");
  setTimeout(() => $("f-customer-input").focus(), 100);
}
function closeModal() { $("modal-overlay").classList.remove("open"); }

$("add-btn").addEventListener("click", openModal);
$("modal-cancel").addEventListener("click", closeModal);
$("modal-overlay").addEventListener("click", e => { if (e.target===$("modal-overlay")) closeModal(); });

// ── сохранение заказа ─────────────────────────────────────────────────────────
$("modal-save").addEventListener("click", async () => {
  if (!S.selectedCustomer) { toast("Выберите клиента", true); return; }

  const payload = {
    customer_id:    S.selectedCustomer.id,
    payment_method: $("f-payment").value.trim() || null,
    status:         Number($("f-status").value) || 1,
    order_date:     $("f-date").value           || null,
    description:    $("f-desc").value.trim()    || null,
    items: S.cartItems.map(i => ({
      product_id: i.product.id,
      quantity:   i.quantity,
      unit_price: i.product.price,
    })),
  };

  $("modal-save").textContent = "Создаю...";
  $("modal-save").disabled    = true;
  try {
    await ordersApi.create(payload);
    closeModal();
    toast("Заказ создан ✓");
    loadOrders(); loadStats();
  } catch(e) {
    toast(e.message, true);
    $("modal-save").disabled = false;
  } finally {
    $("modal-save").textContent = "Создать";
  }
});

// ── поиск / сортировка / пагинация ───────────────────────────────────────────
$("search-input").addEventListener("input", debounce(e => {
  S.search = e.target.value.trim(); S.page = 1; loadOrders();
}, 400));

const SORTS = [
  { key:"created_at_desc",  label:"По дате ↓" },
  { key:"created_at_asc",   label:"По дате ↑" },
  { key:"order_number_asc", label:"По номеру" },
];
let si = 0;
$("sort-btn").addEventListener("click", () => {
  si = (si+1) % SORTS.length;
  S.sort = SORTS[si].key;
  $("sort-btn").textContent = "↕ Sort: " + SORTS[si].label;
  S.page = 1; loadOrders();
});

$("btn-prev").addEventListener("click",  () => { if (S.page>1)            { S.page--; loadOrders(); } });
$("btn-next").addEventListener("click",  () => { if (S.page<S.totalPages) { S.page++; loadOrders(); } });
$("btn-next2").addEventListener("click", () => { if (S.page<S.totalPages) { S.page++; loadOrders(); } });
$("page-input").addEventListener("change", () => {
  const p = parseInt($("page-input").value);
  if (p>=1 && p<=S.totalPages) { S.page=p; loadOrders(); }
});

// ── старт ─────────────────────────────────────────────────────────────────────
(async () => {
  await loadStatuses();
  await loadStats();
  await loadOrders();
})();