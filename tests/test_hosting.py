"""Things that only matter once strangers can reach the API."""
import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.logs import RedactTokens
from app.main import add_home_page


def test_home_page_is_the_web_app_when_it_is_built(tmp_path):
    (tmp_path / "index.html").write_text("<h1>Tab</h1>")
    site = FastAPI()
    site.get("/live")(lambda: {"status": "ok"})
    add_home_page(site, tmp_path)
    c = TestClient(site)
    assert "<h1>Tab</h1>" in c.get("/").text
    assert c.get("/live").json() == {"status": "ok"}  # the API still answers


def test_home_page_goes_to_the_docs_without_a_build(tmp_path):
    site = FastAPI()
    add_home_page(site, tmp_path)
    r = TestClient(site).get("/", follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "/docs"


def test_live_and_health(client):
    assert client.get("/live").json() == {"status": "ok"}
    assert client.get("/health").json() == {"status": "ok"}


@pytest.mark.parametrize("given", ["postgres://u:p@h/db?sslmode=require",
                                   "postgresql://u:p@h/db?sslmode=require",
                                   "postgresql+psycopg://u:p@h/db?sslmode=require"])
def test_database_url_works_as_the_host_gives_it(given):
    assert Settings(database_url=given).database_url == "postgresql+psycopg://u:p@h/db?sslmode=require"


@pytest.mark.parametrize("query", ["limit=-1", "limit=0", "limit=201", "offset=-1"])
def test_bad_paging_is_a_client_error(client, trio, query):
    gid, (_, a), *_ = trio
    assert client.get(f"/groups/{gid}/expenses?{query}", headers=a).status_code == 422


def test_id_too_big_for_the_database_is_a_client_error(client, trio):
    _, (_, a), *_ = trio
    assert client.get("/groups/99999999999999", headers=a).status_code == 422


@pytest.mark.parametrize("number", ["NaN", "1e999"])
@pytest.mark.parametrize("split_type", ["percent", "exact"])
def test_shares_must_be_real_numbers(client, trio, number, split_type):
    gid, (a_id, a), *_ = trio
    body = (f'{{"description": "x", "amount_cents": 100, "paid_by": {a_id}, '
            f'"split_type": "{split_type}", "shares": {{"{a_id}": {number}}}}}')
    r = client.post(f"/groups/{gid}/expenses", content=body, headers={**a, "Content-Type": "application/json"})
    assert r.status_code == 422


def test_tokens_are_hidden_in_logs():
    record = logging.LogRecord("uvicorn.error", logging.INFO, "", 0, '%s - "WebSocket %s" [accepted]',
                               ("1.2.3.4:5", "/groups/1/ws?token=secret123&x=1"), None)
    assert RedactTokens().filter(record)
    assert "secret123" not in record.getMessage()
    assert "/groups/1/ws?token=[hidden]&x=1" in record.getMessage()
