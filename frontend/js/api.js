/**
 * api.js — все запросы к бэкенду.
 *
 * Статусы запрашиваются на /order-statuses (не /orders/statuses),
 * чтобы FastAPI не путал "statuses" с числовым {order_id}.
 */

const BASE_URL = "http://localhost:8000";

async function req(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...opts.headers },
    ...opts,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Ошибка ${res.status}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const ordersApi = {
  getStats: ()         => req("/orders/stats"),
  getList:  (p = {})  => {
    const q = new URLSearchParams();
    if (p.search)    q.set("search",    p.search);
    if (p.sort)      q.set("sort",      p.sort);
    if (p.status_id) q.set("status_id", p.status_id);
    q.set("page",      p.page      ?? 1);
    q.set("page_size", p.page_size ?? 10);
    return req(`/orders?${q}`);
  },
  getOne:       (id)       => req(`/orders/${id}`),
  create:       (data)     => req("/orders",             { method: "POST",   body: JSON.stringify(data) }),
  updateStatus: (id, data) => req(`/orders/${id}/status`,{ method: "PATCH",  body: JSON.stringify(data) }),
  delete:       (id)       => req(`/orders/${id}`,       { method: "DELETE" }),
};

// Отдельный префикс /order-statuses — не конфликтует с /orders/{id}
export const statusesApi = {
  getAll: () => req("/order-statuses"),
};

export const customersApi = {
  search: (q) => req(`/customers/search?q=${encodeURIComponent(q)}`),
};

// ── Товары (поиск для модалки заказа) ────────────────────────────────────────
export const productsApi = {
  search: (q = "") => req(`/products/search?q=${encodeURIComponent(q)}`),
};

export const customersFullApi = {
  getList:  (p = {}) => {
    const q = new URLSearchParams();
    if (p.search) q.set("search", p.search);
    if (p.group)  q.set("group",  p.group);
    q.set("page",      p.page      ?? 1);
    q.set("page_size", p.page_size ?? 9);
    return req(`/customers?${q}`);
  },
  getOne:  (id)      => req(`/customers/${id}`),
  create:  (data)    => req("/customers",       { method: "POST",   body: JSON.stringify(data) }),
  update:  (id, data)=> req(`/customers/${id}`, { method: "PATCH",  body: JSON.stringify(data) }),
  delete:  (id)      => req(`/customers/${id}`, { method: "DELETE" }),
};

export const productsFullApi = {
  getStats: ()         => req("/products/stats"),
  getList:  (p = {})  => {
    const q = new URLSearchParams();
    if (p.search) q.set("search",    p.search);
    if (p.sort)   q.set("sort",      p.sort);
    q.set("page",      p.page      ?? 1);
    q.set("page_size", p.page_size ?? 10);
    return req(`/products?${q}`);
  },
  getOne:  (id)       => req(`/products/${id}`),
  create:  (data)     => req("/products",        { method:"POST",  body:JSON.stringify(data) }),
  update:  (id, data) => req(`/products/${id}`,  { method:"PATCH", body:JSON.stringify(data) }),
  deleteMany: (ids)   => {
    const q = ids.map(id => `ids=${id}`).join("&");
    return req(`/products?${q}`, { method:"DELETE" });
  },
};

export const dashboardApi = {
  getSummary:       () => req("/dashboard/summary"),
  getOrdersChart:   () => req("/dashboard/orders-chart"),
  getRevenueChart:  () => req("/dashboard/revenue-chart"),
  getTopProducts:   () => req("/dashboard/top-products"),
  getOrdersByStatus:() => req("/dashboard/orders-by-status"),
};