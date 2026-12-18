"""Idempotency keys for writes.

Phones retry requests on flaky Wi-Fi. Without protection, one tap on "Add
expense" could create two expenses. A client sends an Idempotency-Key header;
the first request with that key does the work and stores its response in the
SAME transaction. A retry with the same key and body gets the stored response
back. The same key with a different body is rejected.
"""
from __future__ import annotations

import hashlib
import json

from fastapi import HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import IdempotencyRecord


def request_hash(path: str, body: dict) -> str:
    return hashlib.sha256((path + json.dumps(body, sort_keys=True, default=str)).encode()).hexdigest()


def replay(db: Session, user_id: int, key: str | None, req_hash: str) -> JSONResponse | None:
    """Return the stored response if this key was already used, else None."""
    if not key:
        return None
    rec = db.scalar(select(IdempotencyRecord).where(IdempotencyRecord.user_id == user_id,
                                                    IdempotencyRecord.key == key))
    if rec is None:
        return None
    if rec.request_hash != req_hash:
        raise HTTPException(422, "Idempotency-Key was already used with a different request")
    return JSONResponse(json.loads(rec.response_body), status_code=rec.status_code,
                        headers={"Idempotent-Replayed": "true"})


def remember(db: Session, user_id: int, key: str | None, req_hash: str, status_code: int, body: dict) -> None:
    """Stage the record in the current transaction (the caller commits)."""
    if key:
        db.add(IdempotencyRecord(user_id=user_id, key=key, request_hash=req_hash,
                                 status_code=status_code, response_body=json.dumps(body, default=str)))


def commit_or_replay(db: Session, user_id: int, key: str | None, req_hash: str) -> JSONResponse | None:
    """Commit. If two identical requests raced and the other one committed first,
    the unique constraint fires: roll back ours and return theirs."""
    try:
        db.commit()
        return None
    except IntegrityError:
        db.rollback()
        stored = replay(db, user_id, key, req_hash)
        if stored is None:
            raise
        return stored
