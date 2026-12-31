"""Keep API tokens out of the server logs.

Browsers can't set headers on a WebSocket, so the token travels in the query
string, and uvicorn logs every URL it serves. This filter blanks the token out.
"""
import logging
import re

TOKEN = re.compile(r"(token=)[^&\s\"]+")


class RedactTokens(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(TOKEN.sub(r"\1[hidden]", a) if isinstance(a, str) else a
                                for a in record.args)
        return True


def redact_tokens() -> None:
    for name in ("uvicorn.access", "uvicorn.error"):
        logging.getLogger(name).addFilter(RedactTokens())
