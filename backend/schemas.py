from datetime import date, datetime
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel


class CustomerSearchOut(BaseModel):
    id: int
    full_name: str
    email: Optional[str] = None
    model_config = {"from_attributes": True}


class StatusOut(BaseModel):
    id: int
    name: str
    model_config = {"from_attributes": True}


class ProductSearchOut(BaseModel):
    id:        int
    name:      str
    price:     Decimal
    available: int
    model_config = {"from_attributes": True}


class OrderItemIn(BaseModel):
    product_id: int
    quantity:   int
    unit_price: Decimal


class OrderItemOut(BaseModel):
    id:           int
    product_id:   int
    product_name: Optional[str] = None
    quantity:     int
    unit_price:   Decimal
    model_config = {"from_attributes": True}


class OrderIn(BaseModel):
    customer_id:    int
    description:    Optional[str]  = None
    status:         int            = 1
    payment_method: Optional[str]  = None
    order_date:     Optional[date] = None
    items:          List[OrderItemIn] = []


class OrderUpdate(BaseModel):
    status:         Optional[int]  = None
    description:    Optional[str]  = None
    payment_method: Optional[str]  = None
    order_date:     Optional[date] = None


class OrderOut(BaseModel):
    id:             int
    order_number:   str
    customer_id:    int
    customer_name:  Optional[str]     = None
    description:    Optional[str]     = None
    status:         int
    status_name:    Optional[str]     = None
    payment_method: Optional[str]     = None
    order_date:     Optional[date]    = None
    created_at:     Optional[datetime]= None
    total_amount:   Optional[Decimal] = None
    items:          List[OrderItemOut] = []
    model_config = {"from_attributes": True}


class OrderListOut(BaseModel):
    items:       List[OrderOut]
    total:       int
    page:        int
    page_size:   int
    total_pages: int


class OrderStatsOut(BaseModel):
    awaiting_count:   int
    awaiting_change:  float
    delivered_count:  int
    delivered_change: float
    on_way_count:     int
    on_way_change:    float


# ── Клиенты (страница Customers) ──────────────────────────────────────────────

class CustomerOut(BaseModel):
    id:         int
    full_name:  str
    phone:      Optional[str] = None
    email:      Optional[str] = None
    country:    Optional[str] = None
    created_at: Optional[datetime] = None
    model_config = {"from_attributes": True}


class CustomerIn(BaseModel):
    full_name:  str
    phone:      Optional[str] = None
    email:      Optional[str] = None
    country_id: Optional[int] = None


class CustomerListOut(BaseModel):
    items:       List[CustomerOut]
    total:       int
    page:        int
    page_size:   int
    total_pages: int


# ── Клиенты (полный CRUD) ─────────────────────────────────────────────────────

class CustomerIn(BaseModel):
    full_name:  str
    phone:      Optional[str] = None
    email:      Optional[str] = None
    country_id: Optional[int] = None
    group:      Optional[str] = None   # Lead | In Progress | On Hold | Closed


class CustomerOut(BaseModel):
    id:           int
    full_name:    str
    phone:        Optional[str]     = None
    email:        Optional[str]     = None
    country_id:   Optional[int]     = None
    country_name: Optional[str]     = None
    group:        Optional[str]     = None
    created_at:   Optional[datetime]= None
    model_config = {"from_attributes": True}


class CustomerListOut(BaseModel):
    items:       List[CustomerOut]
    total:       int
    page:        int
    page_size:   int
    total_pages: int


# ── Товары (полный CRUD + статистика) ────────────────────────────────────────

class ProductStatusOut(BaseModel):
    id:   int
    name: str
    model_config = {"from_attributes": True}


class ProductIn(BaseModel):
    name:   str
    price:  Decimal
    status: Optional[int] = None


class ProductOut(BaseModel):
    id:             int
    name:           str
    price:          Decimal
    status:         Optional[int]     = None
    status_name:    Optional[str]     = None
    display_status: Optional[str]     = None  # In Stock / Restock / Out of Stock
    stock:          int               = 0
    reserved:       int               = 0
    revenue:        Optional[Decimal] = None
    created_at:     Optional[datetime]= None
    model_config = {"from_attributes": True}


class ProductListOut(BaseModel):
    items:       List[ProductOut]
    total:       int
    page:        int
    page_size:   int
    total_pages: int


class ProductStatsOut(BaseModel):
    total_count:      int
    total_change:     int      # новых товаров за неделю
    revenue:          Decimal
    revenue_change:   int
    sold:             int
    sold_change:      float    # % изменение продаж
    avg_weekly:       int
    avg_weekly_change:float


# ── Dashboard ─────────────────────────────────────────────────────────────────

class DashboardSummary(BaseModel):
    total_orders:     int
    orders_week:      int       # новых за 7 дней
    total_customers:  int
    customers_week:   int
    revenue:          Decimal
    revenue_week:     Decimal   # выручка за 7 дней
    avg_check:        Decimal
    available_stock:  int       # кол-во доступных единиц на всех складах
    active_orders:    int       # заказы не в статусе "доставлен"


class ChartPoint(BaseModel):
    label: str     # дата "2025-01-15"
    value: float


class RevenuePoint(BaseModel):
    label: str     # "Янв", "Фев" …
    value: float


class TopProduct(BaseModel):
    id:      int
    name:    str
    sold:    int
    revenue: Decimal


class StatusSlice(BaseModel):
    label: str
    value: int
    pct:   float