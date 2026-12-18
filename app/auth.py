"""Bearer-token auth. Only a SHA-256 hash of each token is stored, so a leaked
database doesn't leak working tokens."""
import hashlib
import secrets

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import Membership, User

bearer = HTTPBearer(auto_error=False)


def new_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def user_from_token(db: Session, token: str | None) -> User | None:
    if not token:
        return None
    return db.scalar(select(User).where(User.token_hash == hash_token(token)))


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer),
                 db: Session = Depends(get_db)) -> User:
    user = user_from_token(db, creds.credentials if creds else None)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid or missing token")
    return user


def is_member(db: Session, group_id: int, user_id: int) -> bool:
    return db.scalar(select(Membership.id).where(Membership.group_id == group_id,
                                                 Membership.user_id == user_id)) is not None


def require_member(db: Session, group_id: int, user: User) -> None:
    # 404 rather than 403, so outsiders can't tell which group ids exist.
    if not is_member(db, group_id, user.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "group not found")
