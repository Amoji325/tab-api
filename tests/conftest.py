import os

# Point the app at a throwaway test database before it is imported.
os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres@localhost:5432/tab_test")
os.environ.setdefault("REDIS_URL", "")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def make_user(client):
    def _make(name: str):
        r = client.post("/users", json={"name": name, "email": f"{name.lower()}@unc.edu"})
        assert r.status_code == 201, r.text
        body = r.json()
        return body["id"], {"Authorization": f"Bearer {body['token']}"}
    return _make


@pytest.fixture()
def trio(client, make_user):
    """A group with three members: Amogh (creator), Bea and Cal."""
    a_id, a = make_user("Amogh")
    b_id, b = make_user("Bea")
    c_id, c = make_user("Cal")
    gid = client.post("/groups", json={"name": "Apartment 4B"}, headers=a).json()["id"]
    for email in ("bea@unc.edu", "cal@unc.edu"):
        assert client.post(f"/groups/{gid}/members", json={"email": email}, headers=a).status_code == 201
    return gid, (a_id, a), (b_id, b), (c_id, c)
