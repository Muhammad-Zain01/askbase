"""Only these fields from remote providers may enter web evidence."""

import ipaddress
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from app.core.errors import ServiceError
from app.services.website_crawler import normalize_url


@dataclass(frozen=True)
class WebResult:
    url: str
    title: str
    text: str
    published: str = ""


def approved_url(url: str, origins: list[str] | None) -> str:
    try:
        normalized = normalize_url(url)
        parts = urlsplit(normalized)
    except ValueError as exc:
        raise ServiceError(422, "Invalid website URL.") from exc
    if parts.scheme != "https" or parts.query or "#" in url:
        raise ServiceError(422, "Choose a public HTTPS page without a query or fragment.")
    if origins is not None and f"https://{parts.netloc}" not in origins:
        raise ServiceError(422, "Choose a page on an allowed website.")
    return normalized


def public_result_url(value, origins):
    # Never connect to a returned URL here. Explicit reads still check DNS and robots locally.
    if not isinstance(value, str) or len(value) > 1000:
        return None
    try:
        url = approved_url(value, origins)
    except ServiceError:
        return None
    host = urlsplit(url).hostname
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        if (not re.fullmatch(r"(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*", host)
                or host.endswith((".local", ".internal", ".localhost", ".lan"))):
            return None
    else:
        if not ip.is_global or ip.is_multicast or ip.is_reserved:
            return None
    return url


def results(rows, origins, *, limit, links=False, sources=None):
    if not isinstance(rows, list):
        raise ServiceError(502, "The web service returned invalid results.")
    found = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        url = public_result_url(row.get("url"), origins)
        if not url or url in found or (sources is not None and url not in sources):
            continue
        def field(name):
            value = row.get(name)
            return value.strip() if isinstance(value, str) else ""

        title = field("title")[:180] or urlsplit(url).hostname
        text = field("description") or field("snippet")
        if not text:
            text = url if links else field("title")
        if text:
            found[url] = WebResult(url, title, text, (field("published_at") or field("date"))[:60])
        if len(found) >= limit:
            break
    return list(found.values())


def crawl_results(rows, origins, limit):
    if not isinstance(rows, list):
        raise ServiceError(502, "The web service returned invalid pages.")
    pages = []
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("metadata"), dict):
            continue
        meta = row["metadata"]
        if meta.get("statusCode", 200) != 200 or meta.get("success") is False or not row.get("markdown"):
            continue
        url = meta.get("finalUrl") or meta.get("url") or meta.get("sourceURL") or meta.get("sourceUrl")
        pages.append(dict(url=url, title=meta.get("title"),
                          description=row["markdown"]))
    return results(pages, origins, limit=limit)


def company_domain(value: str, origins: list[str] | None) -> str:
    """The public host in a domain or address, without `www.`. With an allowed list, its website must be on it."""
    host = urlsplit(value if "://" in value else "https://" + value).hostname or ""
    url = public_result_url("https://" + host.removeprefix("www."), None) if "@" not in value else None
    if not url:
        raise ServiceError(422, "Use a public company domain, such as example.com.")
    domain = urlsplit(url).hostname
    if origins is not None and not {f"https://{domain}", f"https://www.{domain}"} & set(origins):
        raise ServiceError(422, "Choose a company on an allowed website.")
    return domain


def company_profile(brand, domain, partial) -> list[WebResult]:
    """Only what describes the company. Its email address, phone number and street are left out."""
    def words(row, *names):
        values = [row.get(name) for name in names] if isinstance(row, dict) else []
        return [value.strip()[:1000] for value in values if isinstance(value, str) and value.strip()]

    def links(row):
        return [value for value in (row.values() if isinstance(row, dict) else []) if public_result_url(value, None)]

    if not isinstance(brand, dict):
        raise ServiceError(502, "The web service returned an invalid company profile.")
    industries = brand.get("industries")
    staff = brand.get("employees") if isinstance(brand.get("employees"), dict) else {}
    count, low, high = (value if type(value) is int else None for value in map(staff.get, ("count", "min", "max")))
    rows = {
        "Description": words(brand, "description"),
        "Slogan": words(brand, "slogan"),
        "Industry": [" / ".join(pair) for row in (industries if isinstance(industries, list) else [])[:5]
                     if (pair := words(row, "industry", "subindustry"))],
        "Employees": [str(count)] if count is not None else [f"{low}-{high}" if high else f"{low} or more"] if low else [],
        "Headquarters": words(brand.get("address"), "city", "region", "country"),
        "Stock": words(brand.get("stock"), "ticker", "exchange"),
        "Links": [*links(brand.get("links")), *links(brand.get("socials"))][:12],
    }
    lines = [f"{label}: {', '.join(values)}" for label, values in rows.items() if values]
    if not lines:
        return []
    if partial:
        lines.append("Some details could not be found in time.")
    title = (words(brand, "name") or [domain])[0][:180]
    return [WebResult(approved_url("https://" + domain, None), title, "\n".join(lines))]
