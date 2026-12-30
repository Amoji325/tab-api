from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, FiniteFloat, model_validator


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: str


class UserWithToken(UserOut):
    token: str


class GroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class MemberAdd(BaseModel):
    email: EmailStr


class GroupOut(BaseModel):
    id: int
    name: str
    members: list[UserOut]


class ExpenseCreate(BaseModel):
    description: str = Field(min_length=1, max_length=200)
    amount_cents: int = Field(gt=0, le=10_000_000)
    paid_by: int
    split_type: Literal["equal", "exact", "percent"] = "equal"
    # equal: list of user ids. exact: {user_id: cents}. percent: {user_id: percent}.
    participants: list[int] | None = None
    shares: dict[int, FiniteFloat] | None = None

    @model_validator(mode="after")
    def check_split_fields(self):
        if self.split_type == "equal" and not self.participants:
            raise ValueError("equal split needs participants")
        if self.split_type in ("exact", "percent") and not self.shares:
            raise ValueError(f"{self.split_type} split needs shares")
        return self


class ShareOut(BaseModel):
    user_id: int
    amount_cents: int


class ExpenseOut(BaseModel):
    id: int
    group_id: int
    description: str
    amount_cents: int
    paid_by: int
    split_type: str
    created_at: datetime
    shares: list[ShareOut]


class SettlementCreate(BaseModel):
    from_user: int
    to_user: int
    amount_cents: int = Field(gt=0, le=10_000_000)


class SettlementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    group_id: int
    from_user: int
    to_user: int
    amount_cents: int
    created_at: datetime


class BalanceOut(BaseModel):
    user_id: int
    name: str
    net_cents: int  # positive: the group owes this person


class TransferOut(BaseModel):
    from_user: int
    to_user: int
    amount_cents: int
