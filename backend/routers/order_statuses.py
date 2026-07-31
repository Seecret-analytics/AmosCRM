"""
routers/order_statuses.py  —  справочник статусов заказа.

Префикс /order-statuses (не /orders/statuses!).
Это принципиально: если бы маршрут был /orders/statuses,
FastAPI мог бы перепутать "statuses" с {order_id} типа int.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from models import OrderStatus
from schemas import StatusOut

router = APIRouter(prefix="/order-statuses", tags=["order-statuses"])


@router.get("", response_model=list[StatusOut])
def get_all(db: Session = Depends(get_db)):
    rows = db.query(OrderStatus).order_by(OrderStatus.id).all()
    return [StatusOut(id=r.id, name=r.name_order_status) for r in rows]
