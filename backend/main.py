"""
main.py — запуск: uvicorn main:app --reload
Документация: http://localhost:8000/docs
"""
"""
main.py — точка входа.

ЗАПУСКАТЬ ТОЛЬКО ИЗ ПАПКИ backend/:

  cd /Users/seecret/Desktop/crm_project/backend
  uvicorn main:app --reload

Если запускать из корня проекта (crm_project/), Python не найдёт
database.py, models.py, schemas.py — они лежат рядом с main.py внутри backend/.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from database import engine, Base
from routers import orders, order_statuses, customers, products, dashboard

Base.metadata.create_all(bind=engine)

app = FastAPI(title="AmosCRM API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(orders.router)
app.include_router(order_statuses.router)
app.include_router(customers.router)
app.include_router(products.router)   # /products/search
app.include_router(dashboard.router) 

@app.get("/")
def root():
    return {"status": "ok"}