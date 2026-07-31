"""
models.py — описание таблиц базы данных через Python-классы (ORM).
Каждый класс = одна таблица в PostgreSQL.
Взято ERD: customers, orders, order_items, products,
order_status, product_status, countries, warehouses, stock, sales_targets.
"""
"""
models.py — ORM-модели таблиц PostgreSQL.

Главное правило back_populates в SQLAlchemy:
  back_populates должен ссылаться на имя relationship на ДРУГОМ классе,
  а НЕ на имя Column. Если колонка и relationship называются одинаково
  (например, status = Column(...) и status = relationship(...)) — SQLAlchemy
  выбрасывает InvalidRequestError.

Решение: relationship в Order называется status_obj (не status),
и именно "status_obj" прописан в back_populates у OrderStatus.
Аналогично для Product / ProductStatus.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Numeric, Date, Text, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from database import Base
 
 
class Country(Base):
    __tablename__  = "countries"
    __table_args__ = {"extend_existing": True}
 
    id         = Column(Integer, primary_key=True)
    name       = Column(String(100), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
 
    customers = relationship("Customer", back_populates="country")
 
 
class Customer(Base):
    __tablename__  = "customers"
    __table_args__ = {"extend_existing": True}
 
    id         = Column(Integer, primary_key=True)
    full_name  = Column(String(255), nullable=False)
    phone      = Column(String(20))
    email      = Column(String(255))
    country_id = Column(Integer, ForeignKey("countries.id"))
    group      = Column(String(50))   # Lead | In Progress | On Hold | Closed
    created_at = Column(DateTime, default=datetime.utcnow)
 
    country = relationship("Country", back_populates="customers")
    orders  = relationship("Order",   back_populates="customer")
 
 
class OrderStatus(Base):
    __tablename__  = "order_status"
    __table_args__ = {"extend_existing": True}
 
    id                = Column(Integer, primary_key=True)
    name_order_status = Column(String(40), nullable=False)
 
    # back_populates указывает на RELATIONSHIP status_obj в Order,
    # а не на КОЛОНКУ status — иначе SQLAlchemy выбросит InvalidRequestError
    orders = relationship("Order", back_populates="status_obj")
 
 
class ProductStatus(Base):
    __tablename__  = "product_status"
    __table_args__ = {"extend_existing": True}
 
    id                  = Column(Integer, primary_key=True)
    name_product_status = Column(String(40), nullable=False)
 
    products = relationship("Product", back_populates="status_obj")
 
 
class Product(Base):
    __tablename__  = "products"
    __table_args__ = {"extend_existing": True}
 
    id         = Column(Integer, primary_key=True)
    name       = Column(String(255), nullable=False)
    price      = Column(Numeric(10, 2), nullable=False)
    status     = Column(Integer, ForeignKey("product_status.id"))
    created_at = Column(DateTime, default=datetime.utcnow)
 
    status_obj  = relationship("ProductStatus", back_populates="products")
    order_items = relationship("OrderItem",     back_populates="product")
    stock       = relationship("Stock",         back_populates="product")
 
 
class Order(Base):
    __tablename__  = "orders"
    __table_args__ = {"extend_existing": True}
 
    id             = Column(Integer, primary_key=True)
    order_number   = Column(String(10), nullable=False, unique=True)
    customer_id    = Column(Integer, ForeignKey("customers.id"))
    description    = Column(Text)
    status         = Column(Integer, ForeignKey("order_status.id"))
    payment_method = Column(String(50))
    order_date     = Column(Date)
    created_at     = Column(DateTime, default=datetime.utcnow)
    updated_at     = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
 
    customer   = relationship("Customer",    back_populates="orders")
    status_obj = relationship(
        "OrderStatus",
        back_populates="orders",
        foreign_keys=[status],
        lazy="joined",
    )
    items = relationship("OrderItem", back_populates="order")
 
 
class OrderItem(Base):
    __tablename__  = "order_items"
    __table_args__ = {"extend_existing": True}
 
    id         = Column(Integer, primary_key=True)
    order_id   = Column(Integer, ForeignKey("orders.id"))
    product_id = Column(Integer, ForeignKey("products.id"))
    quantity   = Column(Integer, nullable=False)
    unit_price = Column(Numeric(10, 2), nullable=False)
 
    order   = relationship("Order",   back_populates="items")
    product = relationship("Product", back_populates="order_items")
 
 
class Warehouse(Base):
    __tablename__  = "warehouses"
    __table_args__ = {"extend_existing": True}
 
    id         = Column(Integer, primary_key=True)
    name       = Column(String(100), nullable=False)
    address    = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)
 
    stock = relationship("Stock", back_populates="warehouse")
 
 
class Stock(Base):
    __tablename__  = "stock"
    __table_args__ = {"extend_existing": True}
 
    id           = Column(Integer, primary_key=True)
    product_id   = Column(Integer, ForeignKey("products.id"))
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"))
    quantity     = Column(Integer, default=0)
    reserved     = Column(Integer, default=0)
    updated_at   = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
 
    product   = relationship("Product",   back_populates="stock")
    warehouse = relationship("Warehouse", back_populates="stock")
 
 
class SalesTarget(Base):
    __tablename__  = "sales_targets"
    __table_args__ = {"extend_existing": True}
 
    id            = Column(Integer, primary_key=True)
    year          = Column(Integer, nullable=False)
    month         = Column(Integer, nullable=False)
    target_amount = Column(Numeric(12, 2), nullable=False)