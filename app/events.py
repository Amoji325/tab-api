"""Real-time updates. When an expense or payment is added, every member with the
group open gets an event over their WebSocket.

Two implementations behind one interface:
  * InMemoryBus: one server process; simple and dependency-free.
  * RedisBus: Redis pub/sub, so events reach clients connected to ANY server
    instance when you run more than one behind a load balancer.
"""
from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from collections.abc import AsyncIterator

import anyio


def channel(group_id: int) -> str:
    return f"group:{group_id}"


class InMemoryBus:
    def __init__(self) -> None:
        self._subs: dict[int, set[asyncio.Queue]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def publish(self, group_id: int, event: dict) -> None:
        # Called from sync request handlers, which run in a worker thread, so hand
        # the message to the event loop thread-safely.
        if self._loop is None:
            return
        msg = json.dumps(event)
        for q in list(self._subs.get(group_id, ())):
            self._loop.call_soon_threadsafe(q.put_nowait, msg)

    async def subscribe(self, group_id: int) -> AsyncIterator[str]:
        """Registers the listener before returning, so no event published after
        this call can be missed."""
        q: asyncio.Queue = asyncio.Queue()
        self._subs[group_id].add(q)

        async def messages():
            try:
                while True:
                    yield await q.get()
            finally:
                self._subs[group_id].discard(q)
        return messages()


class RedisBus:
    def __init__(self, url: str) -> None:
        import redis
        import redis.asyncio as aredis
        self._sync = redis.Redis.from_url(url)
        self._async = aredis.Redis.from_url(url)

    def bind_loop(self, loop) -> None:  # not needed for Redis
        pass

    def publish(self, group_id: int, event: dict) -> None:
        self._sync.publish(channel(group_id), json.dumps(event))

    async def subscribe(self, group_id: int) -> AsyncIterator[str]:
        """Waits for Redis to confirm the subscription before returning."""
        pubsub = self._async.pubsub()
        await pubsub.subscribe(channel(group_id))
        await pubsub.get_message(timeout=1.0)  # the 'subscribe' confirmation

        async def messages():
            try:
                async for message in pubsub.listen():
                    if message["type"] == "message":
                        yield message["data"].decode()
            finally:
                with anyio.CancelScope(shield=True):  # hang up properly even when cancelled
                    await pubsub.unsubscribe(channel(group_id))
                    await pubsub.aclose()
        return messages()


def make_bus(redis_url: str):
    return RedisBus(redis_url) if redis_url else InMemoryBus()
