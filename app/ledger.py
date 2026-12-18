"""Pure money logic: splitting expenses and simplifying debts. No database here,
so all of it is easy to unit test."""
from __future__ import annotations

import heapq


class SplitError(ValueError):
    pass


def split_equal(amount_cents: int, user_ids: list[int]) -> dict[int, int]:
    """Split as evenly as possible. Leftover cents go to the first members in
    sorted order, so the result is deterministic and always sums exactly."""
    if not user_ids:
        raise SplitError("need at least one participant")
    ids = sorted(set(user_ids))
    base, remainder = divmod(amount_cents, len(ids))
    return {uid: base + (1 if i < remainder else 0) for i, uid in enumerate(ids)}


def split_exact(amount_cents: int, shares: dict[int, int]) -> dict[int, int]:
    if any(v < 0 for v in shares.values()):
        raise SplitError("shares can't be negative")
    if sum(shares.values()) != amount_cents:
        raise SplitError(f"shares add up to {sum(shares.values())} cents, expense is {amount_cents}")
    return dict(shares)


def split_percent(amount_cents: int, percents: dict[int, float]) -> dict[int, int]:
    """Percentages must total 100. Uses the largest-remainder method so rounding
    never loses or invents a cent."""
    if any(p < 0 for p in percents.values()):
        raise SplitError("percentages can't be negative")
    if abs(sum(percents.values()) - 100) > 1e-9:
        raise SplitError("percentages must add up to 100")
    raw = {uid: amount_cents * p / 100 for uid, p in percents.items()}
    result = {uid: int(v) for uid, v in raw.items()}
    leftover = amount_cents - sum(result.values())
    by_fraction = sorted(raw, key=lambda uid: (-(raw[uid] - result[uid]), uid))
    for uid in by_fraction[:leftover]:
        result[uid] += 1
    return result


def simplify_debts(balances: dict[int, int]) -> list[tuple[int, int, int]]:
    """Turn net balances into a short list of payments (from, to, cents).

    A positive balance means the group owes you; negative means you owe.
    Greedy: repeatedly match the person who owes the most with the person owed
    the most. Each payment zeroes out at least one person, so there are at most
    n - 1 payments. (Finding the true minimum is NP-hard, so greedy is the
    standard practical choice.) Runs in O(n log n) with two heaps.
    """
    if sum(balances.values()) != 0:
        raise ValueError("balances must sum to zero")
    creditors = [(-amt, uid) for uid, amt in balances.items() if amt > 0]
    debtors = [(amt, uid) for uid, amt in balances.items() if amt < 0]
    heapq.heapify(creditors)
    heapq.heapify(debtors)

    payments: list[tuple[int, int, int]] = []
    while creditors and debtors:
        credit, creditor = heapq.heappop(creditors)
        debt, debtor = heapq.heappop(debtors)
        credit, debt = -credit, -debt
        pay = min(credit, debt)
        payments.append((debtor, creditor, pay))
        if credit > pay:
            heapq.heappush(creditors, (-(credit - pay), creditor))
        if debt > pay:
            heapq.heappush(debtors, (-(debt - pay), debtor))
    return payments
