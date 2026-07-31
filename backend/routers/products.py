"""
routers/products.py — вкладка Products.

Маршруты:
  GET  /products/stats      — 4 карточки статистики
  GET  /products/search     — живой поиск для модалки заказа
  GET  /products            — список с поиском, сортировкой, пагинацией
  POST /products            — создать товар
  GET  /products/{id}       — один товар
  PATCH /products/{id}      — обновить товар
  DELETE /products/{id}     — удалить (один или список)
"""
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from database import get_db
from models import Product, ProductStatus, Stock, OrderItem, Order
from schemas import (
    ProductSearchOut, ProductOut, ProductIn,
    ProductListOut, ProductStatsOut, ProductStatusOut
)

router = APIRouter(prefix="/products", tags=["products"])


# ── helpers ───────────────────────────────────────────────────────────────────

def _stock_info(product_id: int, db: Session):
    """Возвращает (total_quantity, total_reserved) по всем складам."""
    row = (
        db.query(
            func.coalesce(func.sum(Stock.quantity), 0).label("qty"),
            func.coalesce(func.sum(Stock.reserved),  0).label("res"),
        )
        .filter(Stock.product_id == product_id)
        .first()
    )
    return int(row.qty), int(row.res)


def _revenue(product_id: int, db: Session) -> Decimal:
    """Выручка = сумма (unit_price * quantity) по всем позициям заказов."""
    result = (
        db.query(
            func.coalesce(
                func.sum(OrderItem.unit_price * OrderItem.quantity), 0
            )
        )
        .filter(OrderItem.product_id == product_id)
        .scalar()
    )
    return Decimal(str(result))


def _to_out(p: Product, db: Session) -> ProductOut:
    qty, res = _stock_info(p.id, db)
    rev      = _revenue(p.id, db)
    status_name = p.status_obj.name_product_status if p.status_obj else None

    # Автоматический статус по остатку
    if qty == 0:
        display_status = "Out of Stock"
    elif qty - res <= 10:
        display_status = "Restock"
    else:
        display_status = "In Stock"

    return ProductOut(
        id=p.id,
        name=p.name,
        price=p.price,
        status=p.status,
        status_name=status_name,
        display_status=display_status,
        stock=qty,
        reserved=res,
        revenue=rev,
        created_at=p.created_at,
    )


# ── фиксированные маршруты ВЫШЕ /{id} ────────────────────────────────────────

@router.get("/stats", response_model=ProductStatsOut)
def get_stats(db: Session = Depends(get_db)):
    """4 карточки: Total products, Revenue, Sold, Avg. weekly sales."""
    now       = datetime.utcnow()
    week_ago  = now - timedelta(days=7)
    week2_ago = now - timedelta(days=14)

    total_now  = db.query(func.count(Product.id)).scalar() or 0
    total_prev = (
        db.query(func.count(Product.id))
        .filter(Product.created_at < week_ago)
        .scalar() or 0
    )
    new_this_week = total_now - total_prev

    # Выручка — сумма всех позиций заказов
    revenue = db.query(
        func.coalesce(func.sum(OrderItem.unit_price * OrderItem.quantity), 0)
    ).scalar()
    revenue = Decimal(str(revenue))

    # Продано — кол-во проданных единиц (все позиции заказов)
    sold = db.query(
        func.coalesce(func.sum(OrderItem.quantity), 0)
    ).scalar() or 0

    sold_prev = (
        db.query(func.coalesce(func.sum(OrderItem.quantity), 0))
        .join(Order, OrderItem.order_id == Order.id)
        .filter(Order.created_at < week_ago)
        .scalar() or 0
    )
    sold_cur = (
        db.query(func.coalesce(func.sum(OrderItem.quantity), 0))
        .join(Order, OrderItem.order_id == Order.id)
        .filter(Order.created_at >= week_ago)
        .scalar() or 0
    )

    def pct(cur, prev):
        return round((cur - prev) / prev * 100, 1) if prev else 0.0

    # Средние продажи в неделю (за последние 4 недели)
    four_weeks_ago = now - timedelta(days=28)
    sold_4w = (
        db.query(func.coalesce(func.sum(OrderItem.quantity), 0))
        .join(Order, OrderItem.order_id == Order.id)
        .filter(Order.created_at >= four_weeks_ago)
        .scalar() or 0
    )
    avg_weekly = round(sold_4w / 4, 0)

    sold_4w_prev = (
        db.query(func.coalesce(func.sum(OrderItem.quantity), 0))
        .join(Order, OrderItem.order_id == Order.id)
        .filter(
            Order.created_at >= four_weeks_ago - timedelta(days=28),
            Order.created_at < four_weeks_ago,
        )
        .scalar() or 0
    )
    avg_weekly_prev = round(sold_4w_prev / 4, 0)

    return ProductStatsOut(
        total_count=total_now,
        total_change=new_this_week,
        revenue=revenue,
        revenue_change=new_this_week,   # новых товаров за неделю
        sold=int(sold),
        sold_change=pct(sold_cur, sold_prev),
        avg_weekly=int(avg_weekly),
        avg_weekly_change=pct(avg_weekly, avg_weekly_prev),
    )


@router.get("/search", response_model=list[ProductSearchOut])
def search_products(
    q: str = Query("", description="Часть названия"),
    db: Session = Depends(get_db),
):
    """Поиск для модалки создания заказа."""
    stock_sub = (
        db.query(
            Stock.product_id,
            func.sum(Stock.quantity).label("total_qty"),
            func.sum(Stock.reserved).label("total_reserved"),
        )
        .group_by(Stock.product_id)
        .subquery()
    )
    query = (
        db.query(Product.id, Product.name, Product.price,
                 stock_sub.c.total_qty, stock_sub.c.total_reserved)
        .outerjoin(stock_sub, Product.id == stock_sub.c.product_id)
    )
    if q.strip():
        query = query.filter(Product.name.ilike(f"%{q}%"))
    query = query.order_by(Product.name).limit(20)

    result = []
    for r in query.all():
        total_qty      = int(r.total_qty      or 0)
        total_reserved = int(r.total_reserved or 0)
        available      = total_qty - total_reserved
        if available > 0:
            result.append(ProductSearchOut(
                id=r.id, name=r.name, price=r.price, available=available,
            ))
    return result


@router.get("", response_model=ProductListOut)
def list_products(
    search:    Optional[str] = Query(None),
    sort:      str           = Query("name_asc"),
    page:      int           = Query(1,  ge=1),
    page_size: int           = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(Product)
    if search:
        q = q.filter(Product.name.ilike(f"%{search}%"))

    q = q.order_by({
        "name_asc":    Product.name.asc(),
        "name_desc":   Product.name.desc(),
        "price_asc":   Product.price.asc(),
        "price_desc":  Product.price.desc(),
        "newest":      Product.created_at.desc(),
    }.get(sort, Product.name.asc()))

    total    = q.count()
    products = q.offset((page - 1) * page_size).limit(page_size).all()

    return ProductListOut(
        items=[_to_out(p, db) for p in products],
        total=total, page=page, page_size=page_size,
        total_pages=max(1, -(-total // page_size)),
    )


@router.post("", response_model=ProductOut, status_code=201)
def create_product(data: ProductIn, db: Session = Depends(get_db)):
    p = Product(
        name=data.name,
        price=data.price,
        status=data.status,
        created_at=datetime.utcnow(),
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return _to_out(p, db)


# ── маршруты с {id} НИЖЕ фиксированных ───────────────────────────────────────

@router.get("/{product_id}", response_model=ProductOut)
def get_product(product_id: int, db: Session = Depends(get_db)):
    p = db.query(Product).filter(Product.id == product_id).first()
    if not p:
        raise HTTPException(404, "Товар не найден")
    return _to_out(p, db)


@router.patch("/{product_id}", response_model=ProductOut)
def update_product(product_id: int, data: ProductIn, db: Session = Depends(get_db)):
    p = db.query(Product).filter(Product.id == product_id).first()
    if not p:
        raise HTTPException(404, "Товар не найден")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return _to_out(p, db)


@router.delete("", status_code=204)
def delete_products(
    ids: List[int] = Query(..., description="Список ID через запятую"),
    db: Session = Depends(get_db),
):
    """Удаляет один или несколько товаров по списку ID."""
    db.query(Product).filter(Product.id.in_(ids)).delete(synchronize_session=False)
    db.commit()