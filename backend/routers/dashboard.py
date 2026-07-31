"""
routers/dashboard.py — данные для вкладки Dashboard.

Маршруты:
  GET /dashboard/summary      — 6 KPI-плашек
  GET /dashboard/orders-chart — заказы по дням за последние 30 дней (линейный график)
  GET /dashboard/revenue-chart— выручка по месяцам за последние 6 месяцев (столбчатый)
  GET /dashboard/top-products — топ-5 товаров по выручке
  GET /dashboard/orders-by-status — распределение заказов по статусам (пончик)
"""
from datetime import datetime, timedelta, date
from decimal import Decimal
from typing import List
from collections import defaultdict

from fastapi import APIRouter, Depends
from sqlalchemy import func, extract
from sqlalchemy.orm import Session

from database import get_db
from models import Order, OrderItem, OrderStatus, Customer, Product, Stock
from schemas import (
    DashboardSummary, ChartPoint, RevenuePoint,
    TopProduct, StatusSlice
)

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


# ── /dashboard/summary ────────────────────────────────────────────────────────
@router.get("/summary", response_model=DashboardSummary)
def get_summary(db: Session = Depends(get_db)):
    now      = datetime.utcnow()
    week_ago = now - timedelta(days=7)

    # Всего заказов
    total_orders = db.query(func.count(Order.id)).scalar() or 0
    orders_week  = db.query(func.count(Order.id))\
        .filter(Order.created_at >= week_ago).scalar() or 0

    # Всего клиентов
    total_customers = db.query(func.count(Customer.id)).scalar() or 0
    customers_week  = db.query(func.count(Customer.id))\
        .filter(Customer.created_at >= week_ago).scalar() or 0

    # Общая выручка
    revenue = db.query(
        func.coalesce(func.sum(OrderItem.unit_price * OrderItem.quantity), 0)
    ).scalar()
    revenue = Decimal(str(revenue))

    revenue_week = db.query(
        func.coalesce(func.sum(OrderItem.unit_price * OrderItem.quantity), 0)
    ).join(Order, OrderItem.order_id == Order.id)\
     .filter(Order.created_at >= week_ago).scalar()
    revenue_week = Decimal(str(revenue_week))

    # Средний чек
    avg_check = Decimal("0")
    if total_orders:
        avg_check = round(revenue / total_orders, 2)

    # Товаров на складе (доступно)
    stock_row = db.query(
        func.coalesce(func.sum(Stock.quantity - Stock.reserved), 0)
    ).scalar()
    available_stock = int(stock_row or 0)

    # Заказов в обработке (не доставлены)
    active_orders = db.query(func.count(Order.id))\
        .join(OrderStatus, Order.status == OrderStatus.id)\
        .filter(
            ~OrderStatus.name_order_status.ilike("%deliver%"),
            ~OrderStatus.name_order_status.ilike("%доставл%"),
        ).scalar() or 0

    def pct(cur, prev):
        return round((cur - prev) / prev * 100, 1) if prev else 0.0

    return DashboardSummary(
        total_orders=total_orders,
        orders_week=orders_week,
        total_customers=total_customers,
        customers_week=customers_week,
        revenue=revenue,
        revenue_week=revenue_week,
        avg_check=avg_check,
        available_stock=available_stock,
        active_orders=active_orders,
    )


# ── /dashboard/orders-chart ───────────────────────────────────────────────────
@router.get("/orders-chart", response_model=List[ChartPoint])
def orders_chart(db: Session = Depends(get_db)):
    """Количество заказов по дням за последние 30 дней."""
    since = datetime.utcnow() - timedelta(days=29)

    rows = (
        db.query(
            func.date(Order.created_at).label("day"),
            func.count(Order.id).label("cnt"),
        )
        .filter(Order.created_at >= since)
        .group_by(func.date(Order.created_at))
        .order_by(func.date(Order.created_at))
        .all()
    )

    # Заполняем пропущенные дни нулями
    counts = {str(r.day): r.cnt for r in rows}
    result = []
    for i in range(30):
        d = (since + timedelta(days=i)).date()
        result.append(ChartPoint(label=str(d), value=counts.get(str(d), 0)))
    return result


# ── /dashboard/revenue-chart ──────────────────────────────────────────────────
@router.get("/revenue-chart", response_model=List[RevenuePoint])
def revenue_chart(db: Session = Depends(get_db)):
    """Выручка по месяцам за последние 6 месяцев."""
    now   = datetime.utcnow()
    since = now - timedelta(days=180)

    rows = (
        db.query(
            extract("year",  Order.created_at).label("yr"),
            extract("month", Order.created_at).label("mo"),
            func.coalesce(
                func.sum(OrderItem.unit_price * OrderItem.quantity), 0
            ).label("rev"),
        )
        .join(OrderItem, OrderItem.order_id == Order.id)
        .filter(Order.created_at >= since)
        .group_by("yr", "mo")
        .order_by("yr", "mo")
        .all()
    )

    # Формируем все 6 месяцев (с заполнением нулями)
    months_map = {}
    for r in rows:
        key = f"{int(r.yr)}-{int(r.mo):02d}"
        months_map[key] = float(r.rev)

    MONTH_NAMES = ["Янв","Фев","Мар","Апр","Май","Июн",
                   "Июл","Авг","Сен","Окт","Ноя","Дек"]
    result = []
    for i in range(5, -1, -1):
        d   = now - timedelta(days=30 * i)
        key = f"{d.year}-{d.month:02d}"
        result.append(RevenuePoint(
            label=MONTH_NAMES[d.month - 1],
            value=months_map.get(key, 0.0),
        ))
    return result


# ── /dashboard/top-products ───────────────────────────────────────────────────
@router.get("/top-products", response_model=List[TopProduct])
def top_products(db: Session = Depends(get_db)):
    """Топ-5 товаров по суммарной выручке."""
    rows = (
        db.query(
            Product.id,
            Product.name,
            func.sum(OrderItem.quantity).label("sold"),
            func.sum(OrderItem.unit_price * OrderItem.quantity).label("revenue"),
        )
        .join(OrderItem, OrderItem.product_id == Product.id)
        .group_by(Product.id, Product.name)
        .order_by(func.sum(OrderItem.unit_price * OrderItem.quantity).desc())
        .limit(5)
        .all()
    )
    return [
        TopProduct(
            id=r.id,
            name=r.name,
            sold=int(r.sold),
            revenue=Decimal(str(r.revenue)),
        )
        for r in rows
    ]


# ── /dashboard/orders-by-status ───────────────────────────────────────────────
@router.get("/orders-by-status", response_model=List[StatusSlice])
def orders_by_status(db: Session = Depends(get_db)):
    """Распределение заказов по статусам для диаграммы-пончика."""
    rows = (
        db.query(
            OrderStatus.name_order_status.label("status"),
            func.count(Order.id).label("cnt"),
        )
        .join(Order, Order.status == OrderStatus.id)
        .group_by(OrderStatus.name_order_status)
        .order_by(func.count(Order.id).desc())
        .all()
    )
    total = sum(r.cnt for r in rows) or 1
    return [
        StatusSlice(
            label=r.status,
            value=r.cnt,
            pct=round(r.cnt / total * 100, 1),
        )
        for r in rows
    ]