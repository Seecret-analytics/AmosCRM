"""
routers/orders.py

КРИТИЧНО про порядок маршрутов в FastAPI:
  FastAPI проверяет маршруты СВЕРХУ ВНИЗ.
  Если GET /orders/{order_id} объявлен РАНЬШЕ GET /orders/stats,
  то при запросе /orders/stats FastAPI подставит "stats" как order_id (int)
  и вернёт ошибку 422 Unprocessable Entity.
  
  Правило: все маршруты с фиксированными сегментами пути ("stats")
  должны быть объявлены ВЫШЕ маршрутов с параметрами ({order_id}).

Маршруты:
  GET  /orders/stats         — статистика карточек (ВЫШЕ /{id} !)
  GET  /orders               — список с поиском и пагинацией
  POST /orders               — создать заказ (номер генерит триггер БД)
  GET  /orders/{id}          — один заказ
  PATCH /orders/{id}/status  — обновить поля
  DELETE /orders/{id}        — удалить
"""
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import Order, OrderItem, OrderStatus, Customer, Stock
from schemas import OrderIn, OrderUpdate, OrderOut, OrderItemOut, OrderListOut, OrderStatsOut

router = APIRouter(prefix="/orders", tags=["orders"])

# Статусы при которых товар резервируется на складе
RESERVE_STATUSES = {"новый", "new", "ожидает оплаты", "awaiting", "в обработке", "processing"}


def _to_out(order: Order) -> OrderOut:
    total = sum(i.unit_price * i.quantity for i in order.items) if order.items else Decimal("0")
    return OrderOut(
        id=order.id,
        order_number=order.order_number,
        customer_id=order.customer_id,
        customer_name=order.customer.full_name if order.customer else None,
        description=order.description,
        status=order.status,
        status_name=order.status_obj.name_order_status if order.status_obj else None,
        payment_method=order.payment_method,
        order_date=order.order_date,
        created_at=order.created_at,
        total_amount=total,
        items=[
            OrderItemOut(
                id=i.id,
                product_id=i.product_id,
                product_name=i.product.name if i.product else None,
                quantity=i.quantity,
                unit_price=i.unit_price,
            )
            for i in order.items
        ],
    )


def _load(order_id: int, db: Session) -> Order:
    order = (
        db.query(Order)
        .options(
            joinedload(Order.customer),
            joinedload(Order.status_obj),
            joinedload(Order.items).joinedload(OrderItem.product),
        )
        .filter(Order.id == order_id)
        .first()
    )
    if not order:
        raise HTTPException(404, "Заказ не найден")
    return order


def _should_reserve(status_name: Optional[str]) -> bool:
    """True если статус требует резервирования товара на складе."""
    if not status_name:
        return False
    return status_name.lower().strip() in RESERVE_STATUSES


def _reserve_stock(product_id: int, quantity: int, db: Session):
    """
    Увеличивает stock.reserved на quantity для товара.
    Проверяет что доступного количества хватает.
    Суммирует по всем складам — резервирует на первом подходящем.
    """
    stocks = (
        db.query(Stock)
        .filter(Stock.product_id == product_id)
        .order_by(Stock.id)
        .all()
    )
    if not stocks:
        raise HTTPException(400, f"Товар {product_id} не найден на складе")

    available_total = sum(s.quantity - s.reserved for s in stocks)
    if available_total < quantity:
        raise HTTPException(
            400,
            f"Недостаточно товара на складе: доступно {available_total}, запрошено {quantity}"
        )

    # Резервируем по складам в порядке id, пока не покроем весь quantity
    remaining = quantity
    for stock in stocks:
        if remaining <= 0:
            break
        can_reserve = stock.quantity - stock.reserved
        if can_reserve <= 0:
            continue
        reserve_now = min(can_reserve, remaining)
        stock.reserved += reserve_now
        remaining -= reserve_now


# ── /orders/stats — ВЫШЕ /{order_id} ─────────────────────────────────────────

@router.get("/stats", response_model=OrderStatsOut)
def get_stats(db: Session = Depends(get_db)):
    def cnt_total(name: str) -> int:
        return (
            db.query(func.count(Order.id))
            .join(OrderStatus, Order.status == OrderStatus.id)
            .filter(OrderStatus.name_order_status.ilike(f"%{name}%"))
            .scalar() or 0
        )

    def cnt_period(name: str, since: datetime, until: datetime) -> int:
        return (
            db.query(func.count(Order.id))
            .join(OrderStatus, Order.status == OrderStatus.id)
            .filter(
                OrderStatus.name_order_status.ilike(f"%{name}%"),
                Order.created_at >= since,
                Order.created_at < until,
            )
            .scalar() or 0
        )

    def pct(cur: int, prev: int) -> float:
        return round((cur - prev) / prev * 100, 1) if prev else 0.0

    now, week_ago, two_weeks_ago = (
        datetime.utcnow(),
        datetime.utcnow() - timedelta(days=7),
        datetime.utcnow() - timedelta(days=14),
    )

    return OrderStatsOut(
        awaiting_count=cnt_total("Ожидает оплаты"),
        awaiting_change=pct(cnt_period("Ожидает оплаты", week_ago, now),
                            cnt_period("Ожидает оплаты", two_weeks_ago, week_ago)),
        delivered_count=cnt_total("Доставлен"),
        delivered_change=pct(cnt_period("Доставлен", week_ago, now),
                             cnt_period("Доставлен", two_weeks_ago, week_ago)),
        on_way_count=cnt_total("В пути"),
        on_way_change=pct(cnt_period("В пути", week_ago, now),
                          cnt_period("В пути", two_weeks_ago, week_ago)),
    )


@router.get("", response_model=OrderListOut)
def list_orders(
    search:    Optional[str] = Query(None),
    sort:      str           = Query("created_at_desc"),
    status_id: Optional[int] = Query(None),
    page:      int           = Query(1,  ge=1),
    page_size: int           = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(Order).options(
        joinedload(Order.customer),
        joinedload(Order.status_obj),
        joinedload(Order.items).joinedload(OrderItem.product),
    )
    if search:
        q = q.join(Customer, Order.customer_id == Customer.id).filter(
            Order.order_number.ilike(f"%{search}%") |
            Customer.full_name.ilike(f"%{search}%")
        )
    if status_id:
        q = q.filter(Order.status == status_id)

    q = q.order_by({
        "created_at_desc":  Order.created_at.desc(),
        "created_at_asc":   Order.created_at.asc(),
        "order_date_desc":  Order.order_date.desc(),
        "order_date_asc":   Order.order_date.asc(),
        "order_number_asc": Order.order_number.asc(),
    }.get(sort, Order.created_at.desc()))

    total  = q.count()
    orders = q.offset((page - 1) * page_size).limit(page_size).all()
    return OrderListOut(
        items=[_to_out(o) for o in orders],
        total=total, page=page, page_size=page_size,
        total_pages=max(1, -(-total // page_size)),
    )


@router.post("", response_model=OrderOut, status_code=201)
def create_order(data: OrderIn, db: Session = Depends(get_db)):
    if not db.query(Customer).filter(Customer.id == data.customer_id).first():
        raise HTTPException(404, "Клиент не найден")

    # Определяем нужно ли резервировать (по имени статуса)
    status_name = None
    if data.status:
        st = db.query(OrderStatus).filter(OrderStatus.id == data.status).first()
        status_name = st.name_order_status if st else None

    # Проверяем наличие ВСЕХ товаров ДО создания заказа
    for item in data.items:
        stocks = db.query(Stock).filter(Stock.product_id == item.product_id).all()
        available = sum(s.quantity - s.reserved for s in stocks)
        if available < item.quantity:
            raise HTTPException(
                400,
                f"Товар ID={item.product_id}: доступно {available} шт., "
                f"запрошено {item.quantity} шт."
            )

    order = Order(
        customer_id=data.customer_id,
        description=data.description,
        status=data.status,
        payment_method=data.payment_method,
        order_date=data.order_date or date.today(),
    )
    db.add(order)
    db.flush()  # триггер БД заполнит order_number

    for item in data.items:
        db.add(OrderItem(
            order_id=order.id,
            product_id=item.product_id,
            quantity=item.quantity,
            unit_price=item.unit_price,
        ))
        # Резервируем если статус требует
        if _should_reserve(status_name):
            _reserve_stock(item.product_id, item.quantity, db)

    db.commit()
    return _to_out(_load(order.id, db))


# ── маршруты с {order_id} — НИЖЕ фиксированных ───────────────────────────────

@router.get("/{order_id}", response_model=OrderOut)
def get_order(order_id: int, db: Session = Depends(get_db)):
    return _to_out(_load(order_id, db))


@router.patch("/{order_id}/status", response_model=OrderOut)
def update_order(order_id: int, data: OrderUpdate, db: Session = Depends(get_db)):
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order:
        raise HTTPException(404, "Заказ не найден")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(order, k, v)
    order.updated_at = datetime.utcnow()
    db.commit()
    return _to_out(_load(order_id, db))


@router.delete("/{order_id}", status_code=204)
def delete_order(order_id: int, db: Session = Depends(get_db)):
    if not db.query(Order).filter(Order.id == order_id).first():
        raise HTTPException(404, "Заказ не найден")
    db.query(OrderItem).filter(OrderItem.order_id == order_id).delete()
    db.query(Order).filter(Order.id == order_id).delete()
    db.commit()