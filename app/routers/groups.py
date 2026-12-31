from contextlib import suppress

import anyio
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from sqlalchemy import func, select, union_all
from sqlalchemy.orm import Session, selectinload

from .. import idempotency
from ..auth import current_user, is_member, require_member, user_from_token
from ..db import SessionLocal, get_db
from ..ledger import SplitError, simplify_debts, split_equal, split_exact, split_percent
from ..models import Expense, ExpenseShare, Group, Membership, Settlement, User
from ..schemas import (BalanceOut, ExpenseCreate, ExpenseOut, GroupCreate, GroupOut, MemberAdd,
                       SettlementCreate, SettlementOut, TransferOut, UserOut)

router = APIRouter(prefix="/groups", tags=["groups"])


def _group_out(db: Session, group_id: int) -> GroupOut:
    group = db.scalar(select(Group).where(Group.id == group_id)
                      .options(selectinload(Group.members).selectinload(Membership.user)))
    members = sorted((UserOut.model_validate(m.user) for m in group.members), key=lambda u: u.id)
    return GroupOut(id=group.id, name=group.name, members=members)


def _member_ids(db: Session, group_id: int) -> set[int]:
    return set(db.scalars(select(Membership.user_id).where(Membership.group_id == group_id)))


def _expense_out(e: Expense) -> ExpenseOut:
    return ExpenseOut(id=e.id, group_id=e.group_id, description=e.description, amount_cents=e.amount_cents,
                      paid_by=e.paid_by, split_type=e.split_type, created_at=e.created_at,
                      shares=sorted(({"user_id": s.user_id, "amount_cents": s.amount_cents} for s in e.shares),
                                    key=lambda s: s["user_id"]))


@router.post("", response_model=GroupOut, status_code=201)
def create_group(body: GroupCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    group = Group(name=body.name, created_by=user.id)
    group.members.append(Membership(user_id=user.id))
    db.add(group)
    db.commit()
    return _group_out(db, group.id)


@router.get("/{group_id}", response_model=GroupOut)
def get_group(group_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_member(db, group_id, user)
    return _group_out(db, group_id)


@router.post("/{group_id}/members", response_model=GroupOut, status_code=201)
def add_member(group_id: int, body: MemberAdd, request: Request,
               user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_member(db, group_id, user)
    new = db.scalar(select(User).where(User.email == body.email.lower()))
    if new is None:
        raise HTTPException(404, "no user with that email; ask them to sign up first")
    if not is_member(db, group_id, new.id):
        db.add(Membership(group_id=group_id, user_id=new.id))
        db.commit()
        request.app.state.bus.publish(group_id, {"type": "member_added", "user_id": new.id})
    return _group_out(db, group_id)


@router.post("/{group_id}/expenses", response_model=ExpenseOut, status_code=201)
def add_expense(group_id: int, body: ExpenseCreate, request: Request,
                idempotency_key: str | None = Header(default=None, max_length=100),
                user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_member(db, group_id, user)
    req_hash = idempotency.request_hash(request.url.path, body.model_dump())
    if (stored := idempotency.replay(db, user.id, idempotency_key, req_hash)) is not None:
        return stored

    members = _member_ids(db, group_id)
    involved = {body.paid_by} | set(body.participants or []) | set((body.shares or {}).keys())
    if not involved <= members:
        raise HTTPException(422, f"not group members: {sorted(involved - members)}")
    try:
        if body.split_type == "equal":
            shares = split_equal(body.amount_cents, body.participants)
        elif body.split_type == "exact":
            if any(v != int(v) for v in body.shares.values()):
                raise SplitError("exact shares must be whole cents")
            shares = split_exact(body.amount_cents, {k: int(v) for k, v in body.shares.items()})
        else:
            shares = split_percent(body.amount_cents, body.shares)
    except SplitError as e:
        raise HTTPException(422, str(e))

    expense = Expense(group_id=group_id, paid_by=body.paid_by, description=body.description,
                      amount_cents=body.amount_cents, split_type=body.split_type,
                      shares=[ExpenseShare(user_id=u, amount_cents=c) for u, c in shares.items()])
    db.add(expense)
    db.flush()  # assigns the id inside the open transaction
    out = _expense_out(expense)
    idempotency.remember(db, user.id, idempotency_key, req_hash, 201, out.model_dump(mode="json"))
    if (stored := idempotency.commit_or_replay(db, user.id, idempotency_key, req_hash)) is not None:
        return stored
    request.app.state.bus.publish(group_id, {"type": "expense_added", "expense": out.model_dump(mode="json")})
    return out


@router.get("/{group_id}/expenses", response_model=list[ExpenseOut])
def list_expenses(group_id: int, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                  user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_member(db, group_id, user)
    rows = db.scalars(select(Expense).where(Expense.group_id == group_id)
                      .options(selectinload(Expense.shares))
                      .order_by(Expense.created_at.desc(), Expense.id.desc())
                      .limit(limit).offset(offset))
    return [_expense_out(e) for e in rows]


@router.delete("/{group_id}/expenses/{expense_id}", status_code=204)
def delete_expense(group_id: int, expense_id: int, request: Request,
                   user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Remove an expense and its shares, for example after a typo."""
    require_member(db, group_id, user)
    expense = db.scalar(select(Expense).where(Expense.id == expense_id, Expense.group_id == group_id))
    if expense is None:
        raise HTTPException(404, "expense not found")
    db.delete(expense)
    db.commit()
    request.app.state.bus.publish(group_id, {"type": "expense_deleted", "expense_id": expense_id})


@router.get("/{group_id}/settlements", response_model=list[SettlementOut])
def list_settlements(group_id: int, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                     user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Payments already made, newest first."""
    require_member(db, group_id, user)
    return db.scalars(select(Settlement).where(Settlement.group_id == group_id)
                      .order_by(Settlement.created_at.desc(), Settlement.id.desc())
                      .limit(limit).offset(offset)).all()


@router.post("/{group_id}/settlements", response_model=SettlementOut, status_code=201)
def record_settlement(group_id: int, body: SettlementCreate, request: Request,
                      idempotency_key: str | None = Header(default=None, max_length=100),
                      user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_member(db, group_id, user)
    req_hash = idempotency.request_hash(request.url.path, body.model_dump())
    if (stored := idempotency.replay(db, user.id, idempotency_key, req_hash)) is not None:
        return stored
    if body.from_user == body.to_user:
        raise HTTPException(422, "can't pay yourself")
    members = _member_ids(db, group_id)
    if not {body.from_user, body.to_user} <= members:
        raise HTTPException(422, "both people must be group members")

    s = Settlement(group_id=group_id, **body.model_dump())
    db.add(s)
    db.flush()
    out = SettlementOut.model_validate(s)
    idempotency.remember(db, user.id, idempotency_key, req_hash, 201, out.model_dump(mode="json"))
    if (stored := idempotency.commit_or_replay(db, user.id, idempotency_key, req_hash)) is not None:
        return stored
    request.app.state.bus.publish(group_id, {"type": "settlement_added", "settlement": out.model_dump(mode="json")})
    return out


@router.delete("/{group_id}/settlements/{settlement_id}", status_code=204)
def delete_settlement(group_id: int, settlement_id: int, request: Request,
                      user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Undo a payment that was recorded by mistake."""
    require_member(db, group_id, user)
    s = db.scalar(select(Settlement).where(Settlement.id == settlement_id, Settlement.group_id == group_id))
    if s is None:
        raise HTTPException(404, "payment not found")
    db.delete(s)
    db.commit()
    request.app.state.bus.publish(group_id, {"type": "settlement_deleted", "settlement_id": settlement_id})


def compute_balances(db: Session, group_id: int) -> dict[int, int]:
    """Net balance per member, computed in one SQL query.

    + what you paid for expenses     - your share of expenses
    + payments you sent              - payments you received
    """
    paid = select(Expense.paid_by.label("uid"), Expense.amount_cents.label("amt")).where(Expense.group_id == group_id)
    owed = (select(ExpenseShare.user_id.label("uid"), (-ExpenseShare.amount_cents).label("amt"))
            .join(Expense, Expense.id == ExpenseShare.expense_id).where(Expense.group_id == group_id))
    sent = select(Settlement.from_user.label("uid"), Settlement.amount_cents.label("amt")).where(Settlement.group_id == group_id)
    received = (select(Settlement.to_user.label("uid"), (-Settlement.amount_cents).label("amt"))
                .where(Settlement.group_id == group_id))
    movements = union_all(paid, owed, sent, received).subquery()
    totals = dict(db.execute(select(movements.c.uid, func.sum(movements.c.amt)).group_by(movements.c.uid)).all())
    return {uid: int(totals.get(uid, 0)) for uid in _member_ids(db, group_id)}


@router.get("/{group_id}/balances", response_model=list[BalanceOut])
def balances(group_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require_member(db, group_id, user)
    bal = compute_balances(db, group_id)
    names = dict(db.execute(select(User.id, User.name).where(User.id.in_(bal))).all())
    return [BalanceOut(user_id=u, name=names[u], net_cents=c) for u, c in sorted(bal.items())]


@router.get("/{group_id}/settle-up", response_model=list[TransferOut])
def settle_up(group_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The fewest-payments plan to get everyone back to zero."""
    require_member(db, group_id, user)
    return [TransferOut(from_user=f, to_user=t, amount_cents=a)
            for f, t, a in simplify_debts(compute_balances(db, group_id))]


@router.websocket("/{group_id}/ws")
async def group_events(websocket: WebSocket, group_id: int, token: str | None = None):
    # Browsers can't set headers on WebSocket connections, so the token comes in the query string.
    with SessionLocal() as db:
        user = user_from_token(db, token)
        allowed = user is not None and is_member(db, group_id, user.id)
    if not allowed:
        await websocket.close(code=1008)  # policy violation
        return
    # Subscribe first, then accept: anything published after the client is
    # connected is guaranteed to reach it.
    messages = await websocket.app.state.bus.subscribe(group_id)
    await websocket.accept()

    # Run two jobs side by side; whichever ends first stops the other. Without the
    # second one, a closed tab would keep its listener in memory until the group's
    # next event.
    try:
        async with anyio.create_task_group() as jobs:
            async def send_events():
                with suppress(WebSocketDisconnect):
                    async for message in messages:
                        await websocket.send_text(message)
                jobs.cancel_scope.cancel()

            async def wait_for_disconnect():
                with suppress(WebSocketDisconnect):
                    while True:
                        await websocket.receive_text()
                jobs.cancel_scope.cancel()

            jobs.start_soon(send_events)
            jobs.start_soon(wait_for_disconnect)
    finally:
        with anyio.CancelScope(shield=True):  # finish tidying up even if we're being cancelled
            await messages.aclose()
