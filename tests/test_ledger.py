import random

import pytest

from app.ledger import SplitError, simplify_debts, split_equal, split_exact, split_percent


def test_equal_split_spreads_leftover_cents():
    # $10.00 three ways: 334 + 333 + 333
    assert split_equal(1000, [3, 1, 2]) == {1: 334, 2: 333, 3: 333}


def test_exact_split_must_add_up():
    with pytest.raises(SplitError):
        split_exact(1000, {1: 500, 2: 400})


def test_percent_split_never_loses_a_cent():
    shares = split_percent(1001, {1: 33.33, 2: 33.33, 3: 33.34})
    assert sum(shares.values()) == 1001


def test_percent_must_total_100():
    with pytest.raises(SplitError):
        split_percent(1000, {1: 50, 2: 40})


def test_simplify_chain_collapses_to_one_payment():
    # A owes B $10, B owes C $10  ->  A pays C $10 directly.
    assert simplify_debts({1: -1000, 2: 0, 3: 1000}) == [(1, 3, 1000)]


def test_simplify_rejects_unbalanced_input():
    with pytest.raises(ValueError):
        simplify_debts({1: 100, 2: -50})


@pytest.mark.parametrize("seed", range(200))
def test_simplify_random_groups(seed):
    """For random groups: the payments settle everyone exactly, use at most n-1
    payments, and nobody both pays and gets paid."""
    rng = random.Random(seed)
    n = rng.randint(2, 12)
    bal = {i: rng.randint(-50_000, 50_000) for i in range(n - 1)}
    bal[n - 1] = -sum(bal.values())

    payments = simplify_debts(bal)

    after = dict(bal)
    for frm, to, amt in payments:
        assert amt > 0
        after[frm] += amt
        after[to] -= amt
    assert all(v == 0 for v in after.values())
    assert len(payments) <= max(n - 1, 0)
    payers = {f for f, _, _ in payments}
    payees = {t for _, t, _ in payments}
    assert not payers & payees
