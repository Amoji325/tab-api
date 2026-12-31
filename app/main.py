import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import DataError

from .config import get_settings
from .db import Base, engine
from .events import make_bus
from .logs import redact_tokens
from .routers import groups, users


@asynccontextmanager
async def lifespan(app: FastAPI):
    redact_tokens()
    Base.metadata.create_all(engine)  # fine for a small project; use Alembic migrations as it grows
    app.state.bus = make_bus(get_settings().redis_url)
    app.state.bus.bind_loop(asyncio.get_running_loop())
    yield


DESCRIPTION = """Split group expenses and settle up in just a few payments.

This page is the reference for developers. For the app itself, go to the [home page](/).

**Try a call:** run `POST /users` to get a token, click **Authorize** and paste it in, then create a group.
Sign up a second made-up person to have someone to split with.

This is a public demo. Use made-up names and emails, because data can be wiped at any time.
Source code: [github.com/Amoji325/tab-api](https://github.com/Amoji325/tab-api)
"""

app = FastAPI(title="Tab", description=DESCRIPTION, version="1.1.0", lifespan=lifespan)
app.include_router(users.router)
app.include_router(groups.router)


@app.exception_handler(RequestValidationError)
def invalid_request(request: Request, exc: RequestValidationError):
    """The default handler echoes the bad value back and crashes when it is NaN
    or infinity, which JSON can't represent. Say what's wrong without the echo."""
    errors = [{"loc": e["loc"], "msg": e["msg"], "type": e["type"]} for e in exc.errors()]
    return JSONResponse({"detail": errors}, status_code=422)


@app.exception_handler(DataError)
def value_not_storable(request: Request, exc: DataError):
    """PostgreSQL refused a value, such as an id too big for the column. That's
    a bad request from the caller, not a server fault."""
    return JSONResponse({"detail": "a value is out of range or can't be stored"}, status_code=422)


@app.get("/live", tags=["ops"])
def live():
    """Is the process up? The host polls this. It skips the database on purpose:
    a short database outage shouldn't restart the server, and constant polling
    shouldn't keep a serverless database awake."""
    return {"status": "ok"}


@app.get("/health", tags=["ops"])
def health():
    """Is the database reachable too?"""
    with engine.connect() as conn:
        conn.execute(text("select 1"))
    return {"status": "ok"}


WEB_DIR = Path(__file__).parent / "web"  # built from frontend/ (see the Dockerfile)


def add_home_page(app: FastAPI, web_dir: Path) -> None:
    """Serve the web app at /. Without a build, as in the API tests, / leads to
    the docs instead. Call this last: the mount catches every path left over."""
    if (web_dir / "index.html").is_file():
        app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    else:
        app.add_api_route("/", lambda: RedirectResponse("/docs"), include_in_schema=False)


add_home_page(app, WEB_DIR)
