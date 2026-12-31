import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
import uvicorn
from websockets.sync.client import connect


def balances(client, gid, headers):
    return {b["user_id"]: b["net_cents"] for b in client.get(f"/groups/{gid}/balances", headers=headers).json()}


def test_requires_token(client):
    assert client.get("/me").status_code == 401


def test_duplicate_email_rejected(client, make_user):
    make_user("Amogh")
    r = client.post("/users", json={"name": "Other", "email": "AMOGH@unc.edu"})
    assert r.status_code == 409


def test_outsider_cannot_see_group(client, trio, make_user):
    gid, *_ = trio
    _, outsider = make_user("Eve")
    assert client.get(f"/groups/{gid}", headers=outsider).status_code == 404
    assert client.get(f"/groups/{gid}/balances", headers=outsider).status_code == 404


def test_full_flow_expenses_balances_settle_up(client, trio):
    gid, (a_id, a), (b_id, b), (c_id, c) = trio
    # Amogh pays $90 for groceries, split three ways.
    r = client.post(f"/groups/{gid}/expenses", headers=a, json={
        "description": "Groceries", "amount_cents": 9000, "paid_by": a_id,
        "split_type": "equal", "participants": [a_id, b_id, c_id]})
    assert r.status_code == 201, r.text
    # Bea pays $30 for pizza for Bea and Cal.
    client.post(f"/groups/{gid}/expenses", headers=b, json={
        "description": "Pizza", "amount_cents": 3000, "paid_by": b_id,
        "split_type": "exact", "shares": {str(b_id): 1500, str(c_id): 1500}})

    assert balances(client, gid, a) == {a_id: 6000, b_id: -1500, c_id: -4500}

    plan = client.get(f"/groups/{gid}/settle-up", headers=c).json()
    assert sorted((p["from_user"], p["to_user"], p["amount_cents"]) for p in plan) == [
        (b_id, a_id, 1500), (c_id, a_id, 4500)]

    # Cal pays Amogh back; balances update.
    r = client.post(f"/groups/{gid}/settlements", headers=c,
                    json={"from_user": c_id, "to_user": a_id, "amount_cents": 4500})
    assert r.status_code == 201
    assert balances(client, gid, a) == {a_id: 1500, b_id: -1500, c_id: 0}
    assert sum(balances(client, gid, a).values()) == 0


def test_split_validation(client, trio):
    gid, (a_id, a), (b_id, _), _ = trio
    r = client.post(f"/groups/{gid}/expenses", headers=a, json={
        "description": "Bad", "amount_cents": 1000, "paid_by": a_id,
        "split_type": "exact", "shares": {str(a_id): 300, str(b_id): 300}})
    assert r.status_code == 422
    assert "add up" in r.json()["detail"]


def test_non_member_in_split_rejected(client, trio, make_user):
    gid, (a_id, a), *_ = trio
    eve_id, _ = make_user("Eve")
    r = client.post(f"/groups/{gid}/expenses", headers=a, json={
        "description": "x", "amount_cents": 1000, "paid_by": a_id,
        "split_type": "equal", "participants": [a_id, eve_id]})
    assert r.status_code == 422


def test_idempotent_retry_creates_one_expense(client, trio):
    gid, (a_id, a), (b_id, _), _ = trio
    body = {"description": "Uber", "amount_cents": 2400, "paid_by": a_id,
            "split_type": "equal", "participants": [a_id, b_id]}
    headers = {**a, "Idempotency-Key": "tap-123"}
    first = client.post(f"/groups/{gid}/expenses", headers=headers, json=body)
    retry = client.post(f"/groups/{gid}/expenses", headers=headers, json=body)
    assert first.status_code == retry.status_code == 201
    assert first.json()["id"] == retry.json()["id"]
    assert retry.headers.get("Idempotent-Replayed") == "true"
    assert len(client.get(f"/groups/{gid}/expenses", headers=a).json()) == 1


def test_idempotency_key_reused_with_different_body(client, trio):
    gid, (a_id, a), (b_id, _), _ = trio
    headers = {**a, "Idempotency-Key": "k1"}
    base = {"description": "Uber", "paid_by": a_id, "split_type": "equal", "participants": [a_id, b_id]}
    client.post(f"/groups/{gid}/expenses", headers=headers, json={**base, "amount_cents": 2400})
    r = client.post(f"/groups/{gid}/expenses", headers=headers, json={**base, "amount_cents": 9999})
    assert r.status_code == 422


def test_concurrent_retries_still_create_one_expense(client, trio):
    """Fire 8 identical requests at once. The unique constraint on
    (user, key) guarantees only one expense is written."""
    gid, (a_id, a), (b_id, _), _ = trio
    body = {"description": "Concert", "amount_cents": 5000, "paid_by": a_id,
            "split_type": "equal", "participants": [a_id, b_id]}
    headers = {**a, "Idempotency-Key": "race-1"}
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda _: client.post(f"/groups/{gid}/expenses", headers=headers, json=body),
                                range(8)))
    assert {r.status_code for r in results} == {201}
    assert len({r.json()["id"] for r in results}) == 1
    assert len(client.get(f"/groups/{gid}/expenses", headers=a).json()) == 1


def test_websocket_receives_new_expense(client, trio):
    gid, (a_id, a), (b_id, b), _ = trio
    token_b = b["Authorization"].split()[1]
    with client.websocket_connect(f"/groups/{gid}/ws?token={token_b}") as ws:
        client.post(f"/groups/{gid}/expenses", headers=a, json={
            "description": "Gas", "amount_cents": 4000, "paid_by": a_id,
            "split_type": "equal", "participants": [a_id, b_id]})
        event = json.loads(ws.receive_text())
    assert event["type"] == "expense_added"
    assert event["expense"]["description"] == "Gas"


def test_websocket_rejects_outsider(client, trio, make_user):
    gid, *_ = trio
    _, eve = make_user("Eve")
    token = eve["Authorization"].split()[1]
    import pytest
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/groups/{gid}/ws?token={token}") as ws:
            ws.receive_text()


def test_delete_expense_undoes_it(client, trio, make_user):
    gid, (a_id, a), (b_id, b), _ = trio
    e = client.post(f"/groups/{gid}/expenses", headers=a, json={
        "description": "Typo", "amount_cents": 9000, "paid_by": a_id, "participants": [a_id, b_id]}).json()
    _, outsider = make_user("Zed")
    assert client.delete(f"/groups/{gid}/expenses/{e['id']}", headers=outsider).status_code == 404
    assert client.delete(f"/groups/{gid}/expenses/{e['id']}", headers=b).status_code == 204
    assert client.delete(f"/groups/{gid}/expenses/{e['id']}", headers=b).status_code == 404
    assert client.get(f"/groups/{gid}/expenses", headers=a).json() == []
    assert all(m["net_cents"] == 0 for m in client.get(f"/groups/{gid}/balances", headers=a).json())


def test_payments_can_be_listed_and_undone(client, trio):
    gid, (a_id, a), (b_id, b), _ = trio
    client.post(f"/groups/{gid}/expenses", headers=a, json={
        "description": "Dinner", "amount_cents": 4000, "paid_by": a_id, "participants": [a_id, b_id]})
    before = client.get(f"/groups/{gid}/balances", headers=a).json()
    p = client.post(f"/groups/{gid}/settlements", headers=b, json={
        "from_user": b_id, "to_user": a_id, "amount_cents": 2000}).json()
    assert [x["id"] for x in client.get(f"/groups/{gid}/settlements", headers=a).json()] == [p["id"]]
    assert client.delete(f"/groups/{gid}/settlements/{p['id']}", headers=a).status_code == 204
    assert client.get(f"/groups/{gid}/settlements", headers=a).json() == []
    assert client.get(f"/groups/{gid}/balances", headers=a).json() == before


def test_cannot_delete_through_another_group(client, trio):
    gid, (a_id, a), *_ = trio
    e = client.post(f"/groups/{gid}/expenses", headers=a, json={
        "description": "Rent", "amount_cents": 100, "paid_by": a_id, "participants": [a_id]}).json()
    other = client.post("/groups", json={"name": "Other"}, headers=a).json()["id"]
    assert client.delete(f"/groups/{other}/expenses/{e['id']}", headers=a).status_code == 404


def test_closed_connections_do_not_pile_up(client, trio):
    """Uses a real server, because the test client tidies up in a way real servers don't."""
    bus = client.app.state.bus
    if not hasattr(bus, "_subs"):
        pytest.skip("only the in-memory bus keeps its listeners in this process")
    gid, (_, a), *_ = trio
    token = a["Authorization"].removeprefix("Bearer ")
    server = uvicorn.Server(uvicorn.Config(client.app, port=0, lifespan="off", log_level="warning",
                                           timeout_graceful_shutdown=2))
    thread = threading.Thread(target=server.run)
    thread.start()
    try:
        assert wait_until(lambda: server.started)
        port = server.servers[0].sockets[0].getsockname()[1]
        for _ in range(3):
            with connect(f"ws://127.0.0.1:{port}/groups/{gid}/ws?token={token}", proxy=None):
                assert wait_until(lambda: bus._subs[gid])
        assert wait_until(lambda: not bus._subs[gid])
    finally:
        server.should_exit = True
        thread.join(timeout=10)


def wait_until(condition, seconds=3):
    deadline = time.monotonic() + seconds
    while not condition() and time.monotonic() < deadline:
        time.sleep(0.02)
    return condition()
