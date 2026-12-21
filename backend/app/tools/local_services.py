"""Services on this computer that a Custom API may call, such as a CRM under development. The operator names each
exact origin in ASKBASE_LOCAL_SERVICES, and only this computer can be named: never another private address."""

import os
from urllib.parse import urlsplit

LOOPBACK = {"localhost": "127.0.0.1", "127.0.0.1": "127.0.0.1", "::1": "::1"}


def local_address(url: str) -> str | None:
    """The loopback address to dial when the URL's origin is listed, or None for every other URL."""
    parts = urlsplit(url)
    origin = f"{parts.scheme}://{parts.netloc}".lower()
    listed = {item.strip().rstrip("/").lower() for item in os.getenv("ASKBASE_LOCAL_SERVICES", "").split(",")}
    if parts.scheme not in ("http", "https") or origin not in listed:
        return None
    return LOOPBACK.get(parts.hostname)
