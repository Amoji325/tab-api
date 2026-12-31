# Tab

Tab works out who owes who. Add what everyone paid on a trip, for the apartment or at dinner,
and it splits each cost and gives you a short list of payments that makes everyone even.

It's two parts in one repo: a REST and WebSocket API (`app/`) and a web app that uses it (`frontend/`).

**Try it live:** <https://tab-api-tv3k.onrender.com>, then click **Try a sample trip**. It runs on a
free plan, so the first visit after a quiet spell can take about a minute to load.
The API's interactive docs are at [/docs](https://tab-api-tv3k.onrender.com/docs).

**Stack:** Python, FastAPI, SQLAlchemy 2.0, PostgreSQL, Redis pub/sub, WebSockets, React, TypeScript, Vite, Docker, GitHub Actions

## What's interesting in here

| Problem | How Tab handles it | Where |
|---|---|---|
| Floats can't store money exactly (0.1 + 0.2 ≠ 0.3) | All money is integer cents. Equal and percent splits use the largest-remainder method, so shares always add up to the exact total. | `app/ledger.py` |
| A retried request on bad Wi-Fi creates a duplicate expense | `Idempotency-Key` header. The response is stored in the same transaction as the expense; retries get the stored response. A unique constraint on (user, key) also covers two retries that arrive at the same moment. | `app/idempotency.py` |
| Six people owe each other in a tangle | Debt simplification: a greedy match of the biggest debtor with the biggest creditor using two heaps, O(n log n), at most n − 1 payments. (The true minimum is NP-hard.) | `ledger.simplify_debts` |
| Everyone's balance screen goes stale | Each group has a WebSocket channel. Writes publish events through Redis pub/sub, so clients connected to any server instance get them. | `app/events.py` |
| Balance math in Python is slow and drifts from the data | Balances are one SQL query: a `UNION ALL` of payments, shares and settlements, summed per member. | `compute_balances` |
| Outsiders probing group ids | Non-members get 404, not 403, so they can't tell which groups exist. Tokens are stored only as SHA-256 hashes. | `app/auth.py` |

## API

| Method | Path | |
|---|---|---|
| POST | `/users` | sign up; returns an API token (shown once) |
| GET | `/me` | current user |
| POST | `/groups` | create a group |
| POST | `/groups/{id}/members` | add a member by email |
| POST | `/groups/{id}/expenses` | add an expense: `equal`, `exact` or `percent` split |
| GET | `/groups/{id}/expenses` | list expenses, newest first |
| DELETE | `/groups/{id}/expenses/{expense_id}` | remove an expense |
| POST | `/groups/{id}/settlements` | record a payment between members |
| GET | `/groups/{id}/settlements` | list payments, newest first |
| DELETE | `/groups/{id}/settlements/{settlement_id}` | undo a payment |
| GET | `/groups/{id}/balances` | net balance per member |
| GET | `/groups/{id}/settle-up` | the payment plan that zeroes everyone out |
| WS | `/groups/{id}/ws?token=...` | live events: `expense_added`, `expense_deleted`, `settlement_added`, `settlement_deleted`, `member_added` |

Interactive docs at `http://localhost:8000/docs` once it's running.

## The web app

A small React and TypeScript app that only talks to the API above. Worth a look:

- **`components/Table.tsx`** draws everyone around a table. A switch compares everyone paying each
  other back with Tab's shorter list.
- **`api.ts`** sends each new expense with an idempotency key. If the connection drops, it can safely
  send the same request again, and the API counts it once.
- **`api.ts`, `watchGroup`** listens for live events and reconnects, waiting longer each time.
- **"What the API just did"** at the bottom of a group lists the requests behind each click.

There are no accounts in the demo. Each name gets a made-up user, and the group's link holds the
token that opens it, after the `#` so it never reaches the server's logs.

## Run it

```bash
docker compose up --build        # everything on :8000, with Postgres and Redis
```

To work on the web app with instant reload, keep that running and in another terminal:

```bash
cd frontend && npm install && npm run dev
```

Example:

```bash
TOKEN=$(curl -s -XPOST localhost:8000/users -H 'content-type: application/json' \
  -d '{"name":"Amogh","email":"amogh@unc.edu"}' | jq -r .token)
curl -s -XPOST localhost:8000/groups -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"name":"Apartment 4B"}'
```

## Put it online for free

The API runs on [Render](https://render.com) and the database on [Neon](https://neon.com),
both on their free plans.

1. In Neon, create a project in AWS US East (N. Virginia) and copy its connection string.
2. Open <https://render.com/deploy?repo=https://github.com/Amoji325/tab-api>. Render reads
   `render.yaml` and asks for `DATABASE_URL`: paste the Neon string there, as is.
3. When the deploy finishes, open the service's URL. It opens the web app.

What free means here: the service sleeps after 15 minutes without traffic, so the first visit
after that takes about a minute. After the first deploy, new commits go live only if CI passes.

Choices made for public hosting:

- `/live` answers without touching the database, so Render's health checks don't keep Neon awake.
  `/health` checks the database too.
- Tokens are blanked out of the logs. WebSocket clients have to send theirs in the URL, which
  the server would otherwise log.
- Bad input (negative page sizes, ids too big for the column, `NaN` shares) gets a 422, not a 500.
- With no `REDIS_URL` set, live events use the in-memory bus. That is correct for one server;
  running two or more needs Redis.

Known gap: there is no rate limiting or email verification, so treat a public copy as a demo.

## Tests

237 API tests (200 of them are one property checked on random groups), run in CI against real PostgreSQL and Redis containers:

- Splitting rules and rounding
- 200 randomized groups checking that the settle-up plan zeroes every balance with at most n − 1 payments
- The full API flow, validation and access control
- Idempotent retries, including 8 identical requests sent concurrently
- WebSocket delivery through both the in-memory bus and Redis
- Hosting: database URL formats, bad input, and tokens hidden from logs
- Closed live connections are cleaned up, checked against a real server

The web app's money helpers have their own tests: `cd frontend && npm test`.

```bash
pip install -r requirements-dev.txt
export DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/tab_test
pytest -q
```

## Next steps

- Alembic migrations instead of `create_all`
- Rate limiting on sign-up
- Recurring expenses (rent) and multi-currency
