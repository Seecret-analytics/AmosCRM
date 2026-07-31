"""
routers/customers.py — вкладка Customers.

Маршруты:
  GET  /customers/search?q=     — живой поиск для модалки заказа
  GET  /customers               — список клиентов (поиск, пагинация, group-фильтр)
  GET  /customers/{id}          — один клиент
  POST /customers               — создать клиента
  PATCH /customers/{id}         — обновить клиента
  DELETE /customers/{id}        — удалить клиента
  GET  /customers/groups/all    — список групп (order_status — используем как CRM-группы)
"""
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from models import Customer, Country
from schemas import (
    CustomerIn, CustomerOut, CustomerListOut, CustomerSearchOut
)

router = APIRouter(prefix="/customers", tags=["customers"])


def _to_out(c: Customer) -> CustomerOut:
    return CustomerOut(
        id=c.id,
        full_name=c.full_name,
        phone=c.phone,
        email=c.email,
        country_id=c.country_id,
        country_name=c.country.name if c.country else None,
        group=c.group,
        created_at=c.created_at,
    )


# ── фиксированные маршруты ВЫШЕ /{id} ────────────────────────────────────────

@router.get("/search", response_model=list[CustomerSearchOut])
def search(q: str = Query(..., min_length=1), db: Session = Depends(get_db)):
    """Живой поиск для модалки создания заказа."""
    rows = (
        db.query(Customer)
        .filter(Customer.full_name.ilike(f"%{q}%"))
        .limit(10).all()
    )
    return [CustomerSearchOut(id=r.id, full_name=r.full_name, email=r.email)
            for r in rows]


@router.get("", response_model=CustomerListOut)
def list_customers(
    search:    Optional[str] = Query(None),
    group:     Optional[str] = Query(None, description="Фильтр по группе"),
    page:      int           = Query(1,  ge=1),
    page_size: int           = Query(9,  ge=1, le=100),  # 9 = 3 колонки × 3 строки
    db: Session = Depends(get_db),
):
    q = db.query(Customer)

    if search:
        q = q.filter(
            Customer.full_name.ilike(f"%{search}%") |
            Customer.email.ilike(f"%{search}%") |
            Customer.phone.ilike(f"%{search}%")
        )
    if group:
        q = q.filter(Customer.group.ilike(group))

    q = q.order_by(Customer.full_name)
    total   = q.count()
    customers = q.offset((page - 1) * page_size).limit(page_size).all()

    return CustomerListOut(
        items=[_to_out(c) for c in customers],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=max(1, -(-total // page_size)),
    )


@router.post("", response_model=CustomerOut, status_code=201)
def create_customer(data: CustomerIn, db: Session = Depends(get_db)):
    c = Customer(
        full_name=data.full_name,
        phone=data.phone,
        email=data.email,
        country_id=data.country_id,
        group=data.group,
        created_at=datetime.utcnow(),
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return _to_out(c)


# ── маршруты с {id} НИЖЕ фиксированных ───────────────────────────────────────

@router.get("/{customer_id}", response_model=CustomerOut)
def get_customer(customer_id: int, db: Session = Depends(get_db)):
    c = db.query(Customer).filter(Customer.id == customer_id).first()
    if not c:
        raise HTTPException(404, "Клиент не найден")
    return _to_out(c)


@router.patch("/{customer_id}", response_model=CustomerOut)
def update_customer(customer_id: int, data: CustomerIn, db: Session = Depends(get_db)):
    c = db.query(Customer).filter(Customer.id == customer_id).first()
    if not c:
        raise HTTPException(404, "Клиент не найден")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(c, k, v)
    db.commit()
    db.refresh(c)
    return _to_out(c)


@router.delete("/{customer_id}", status_code=204)
def delete_customer(customer_id: int, db: Session = Depends(get_db)):
    c = db.query(Customer).filter(Customer.id == customer_id).first()
    if not c:
        raise HTTPException(404, "Клиент не найден")
    db.delete(c)
    db.commit()
