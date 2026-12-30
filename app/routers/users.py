from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import current_user, new_token
from ..db import get_db
from ..models import User
from ..schemas import UserCreate, UserOut, UserWithToken

router = APIRouter(tags=["users"])


@router.post("/users", response_model=UserWithToken, status_code=201)
def sign_up(body: UserCreate, db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "email already registered")
    token, token_hash = new_token()
    user = User(name=body.name, email=email, token_hash=token_hash)
    db.add(user)
    try:
        db.commit()
    except IntegrityError:  # someone else took this email between the check and the commit
        db.rollback()
        raise HTTPException(409, "email already registered")
    return UserWithToken(id=user.id, name=user.name, email=user.email, token=token)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user
