"""
database.py — настройка подключения к PostgreSQL.
Здесь создаётся "движок" (engine), который умеет разговаривать с БД,
и фабрика сессий (SessionLocal) для выполнения запросов.
"""
import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, DeclarativeBase
from dotenv import load_dotenv

load_dotenv()  # загружаем переменные из файла .env

# Строка подключения: postgresql://пользователь:пароль@хост:порт/имя_БД
DATABASE_URL = os.getenv(
    "DATABASE_URL"
)

engine = create_engine(DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Базовый класс для всех моделей таблиц."""
    pass


def get_db():
    """
    Функция-зависимость для FastAPI.
    Открывает сессию БД, отдаёт её в роутер, затем закрывает.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
