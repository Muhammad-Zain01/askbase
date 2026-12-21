"""A Custom API operation's request. The URL is a fixed HTTPS template, and only typed arguments fill it: whole path
segments become one percent-encoded segment each, other arguments go to the query or a JSON body the definition names."""

import re
from urllib.parse import quote, urlsplit, urlunsplit

from app.core.errors import ServiceError
from app.services.website_crawler import normalize_url
from app.tools.local_services import local_address

BODY_METHODS = ("POST", "PUT", "PATCH")
NAME = r"[a-zA-Z][a-zA-Z0-9_]{0,39}"
PLACEHOLDER = re.compile(r"\{(" + NAME + r")\}")
# The client sets these itself. A secret header can neither replace them nor change how the request is framed.
RESERVED_HEADERS = frozenset({
    "host", "content-length", "content-type", "transfer-encoding", "connection", "keep-alive", "upgrade", "te",
    "trailer", "expect", "accept-encoding", "proxy-authorization", "proxy-connection",
    "cookie", "cookie2", "set-cookie",
})


def normalize(url: str) -> str:
    """A listed local service keeps its port, which `normalize_url` refuses for every other address."""
    if not local_address(url):
        return normalize_url(url)
    parts = urlsplit(url)
    checked = urlsplit(normalize_url(urlunsplit((parts.scheme, parts.hostname, parts.path, parts.query, ""))
                                     if parts.hostname != "::1" else f"{parts.scheme}://[::1]{parts.path}"))
    return urlunsplit((parts.scheme, parts.netloc.lower(), checked.path, checked.query, ""))


def template(url: str) -> tuple[str, list[str]]:
    """The normalized template and the parameter names its path segments hold, in order."""
    parts = urlsplit(url)
    if "{" in parts.netloc or "}" in parts.netloc:
        raise ValueError("Use a fixed host. Parameters belong in the path, the query or the body.")
    original = parts.path.split("/")
    names = []
    probe = []
    for segment in original:
        if "{" in segment or "}" in segment:
            match = PLACEHOLDER.fullmatch(segment)
            if not match:
                raise ValueError("Use {name} only as a whole path segment, such as /orders/{number}/status.")
            names.append(match[1])
            segment = "x"
        probe.append(segment)
    if len(set(names)) != len(names):
        raise ValueError("Use each path parameter once.")
    if not names:
        return normalize(url), names
    normalized = urlsplit(normalize(urlunsplit((parts.scheme, parts.netloc, "/".join(probe), "", ""))))
    # A path with a placeholder has slashes already, and normalizing never adds or removes one.
    fixed = normalized.path.split("/")
    path = ["{" + match[1] + "}" if (match := PLACEHOLDER.fullmatch(old)) else new for old, new in zip(original, fixed, strict=True)]
    return urlunsplit((normalized.scheme, normalized.netloc, "/".join(path), "", "")), names


def text(value) -> str:
    return str(value).lower() if isinstance(value, bool) else str(value)


def fill(url: str, args: dict) -> str:
    """The template with each path parameter as exactly one encoded segment. The scheme and host never change."""
    parts = urlsplit(url)
    segments = []
    for segment in parts.path.split("/"):
        if match := PLACEHOLDER.fullmatch(segment):
            value = text(args[match[1]])
            if value in ("", ".", ".."):
                raise ServiceError(422, "Use a value that fits in one address segment.")
            segment = quote(value, safe="")
        segments.append(segment)
    filled = urlunsplit((parts.scheme, parts.netloc, "/".join(segments), "", ""))
    check = urlsplit(filled)
    if (check.scheme, check.netloc, check.path.count("/")) != (parts.scheme, parts.netloc, parts.path.count("/")):
        raise ServiceError(422, "Use a value that fits in one address segment.")
    return filled


def build(request: dict, args: dict) -> tuple[str, dict, dict | None]:
    """The URL, the query and the JSON body of one call, from the saved request definition and validated arguments."""
    url = fill(request["url"], args)
    query = {key: args[key] for key in request["query"] if key in args}
    body = nest({key: args[key] for key in request["body"] if key in args}) if request["body"] else None
    return url, query, body


def nest(values: dict) -> dict:
    """`{"name.firstName": "Ada"}` as `{"name": {"firstName": "Ada"}}`. The saved definition allows no clash."""
    body = {}
    for key, value in values.items():
        *parents, last = key.split(".")
        target = body
        for part in parents:
            target = target.setdefault(part, {})
        target[last] = value
    return body
