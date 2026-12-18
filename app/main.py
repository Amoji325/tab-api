import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import text

from .config import get_settings
from .db import Base, engine
from .events import make_bus
from .routers import groups, users


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)  # fine for a small project; use Alembic migrations as it grows
    app.state.bus = make_bus(get_settings().redis_url)
    app.state.bus.bind_loop(asyncio.get_running_loop())
    yield


app = FastAPI(title="Tab", description="Split group expenses and settle up in as few payments as possible.",
              version="1.0.0", lifespan=lifespan)
app.include_router(users.router)
app.include_router(groups.router)


@app.get("/health", tags=["ops"])
def health():
    with engine.connect() as conn:
        conn.execute(text("select 1"))
    return {"status": "ok"}
