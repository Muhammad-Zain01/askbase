"""Fetch public HTML, discover links, and turn the main content into Markdown."""
import http.client
import ipaddress
import socket
from dataclasses import dataclass
from time import monotonic
from urllib.parse import quote, urljoin, urlsplit, urlunsplit
from xml.etree import ElementTree

from bs4 import BeautifulSoup
from markdownify import MarkdownConverter
from protego import Protego

from app.core.errors import ServiceError
from app.services.usage_service import measure

AGENT = "AskBase"
MAX_BYTES = 2 * 1024 * 1024


def normalize_url(value: str) -> str:
    if any(char.isspace() or ord(char) < 32 or char == "\\" for char in value):
        raise ServiceError(422, "Enter a valid public HTTP or HTTPS URL.")
    try:
        parts = urlsplit(value)
        default_port = {"http": 80, "https": 443}.get(parts.scheme)
        if default_port is None or not parts.hostname or parts.username is not None or parts.port not in (None, default_port):
            raise ValueError
        host = parts.hostname.rstrip(".").encode("idna").decode("ascii").lower()
        if not host or "%" in host:
            raise ValueError
        netloc = f"[{host}]" if ":" in host else host
    except (ValueError, UnicodeError) as exc:
        raise ServiceError(422, "Enter a public HTTP or HTTPS URL without credentials or a custom port.") from exc
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    query = quote(parts.query, safe="/?%:@!$&'()*+,;=-._~")
    return urlunsplit((parts.scheme, netloc, path, query, ""))


def same_site(left: str, right: str) -> bool:
    return urlsplit(left).hostname.removeprefix("www.") == urlsplit(right).hostname.removeprefix("www.")


def public_addresses(host: str, port: int) -> list[str]:
    addresses = list(dict.fromkeys(
        result[4][0] for result in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    ))
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if not ip.is_global or ip.is_multicast or ip.is_reserved:
            raise ServiceError(422, "Only public websites can be added.")
    if not addresses:
        raise ServiceError(422, "The website name could not be resolved.")
    return addresses


class PinnedConnection:
    def __init__(self, addresses):
        self.addresses = addresses

    def connect(self, address, timeout, source_address):
        # Use exactly the addresses we checked while retaining the hostname for HTTP Host and TLS.
        deadline = monotonic() + timeout
        for ip in self.addresses:
            try:
                return socket.create_connection((ip, address[1]), max(0.1, deadline - monotonic()), source_address)
            except OSError:
                if monotonic() >= deadline:
                    break
        raise OSError("No public address accepted the connection.")


@dataclass(frozen=True)
class Response:
    url: str
    status: int
    content_type: str
    charset: str | None
    body: bytes

    def text(self) -> str:
        try:
            return self.body.decode(self.charset or "utf-8", errors="replace")
        except LookupError:
            return self.body.decode("utf-8", errors="replace")


def fetch(url: str, allow) -> Response:
    deadline = monotonic() + 15
    try:
        for _ in range(6):
            if not allow(url):
                raise ServiceError(422, "The URL is outside this site's scope or blocked by robots.txt.")
            parts = urlsplit(url)
            port = 443 if parts.scheme == "https" else 80
            addresses = public_addresses(parts.hostname, port)
            remaining = deadline - monotonic()
            if remaining <= 0:
                raise TimeoutError
            connection_type = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
            connection = connection_type(parts.hostname, port, timeout=min(8, remaining))
            connection._create_connection = PinnedConnection(addresses).connect
            try:
                target = urlunsplit(("", "", parts.path, parts.query, ""))
                with measure("website", "fetch") as dispatch:
                    connection.request("GET", target, headers={"User-Agent": AGENT, "Accept-Encoding": "identity"})
                    reply = connection.getresponse()
                    if dispatch:
                        dispatch.response(reply.status)
                location = reply.getheader("Location")
                if reply.status in (301, 302, 303, 307, 308) and location:
                    url = normalize_url(urljoin(url, location))
                    continue
                body = bytearray()
                if reply.status == 200:
                    while data := reply.read1(65536):
                        body.extend(data)
                        if len(body) > MAX_BYTES:
                            raise ServiceError(413, "This web response exceeds 2 MiB.")
                        if monotonic() > deadline:
                            raise TimeoutError
                return Response(url, reply.status, reply.headers.get_content_type(), reply.headers.get_content_charset(), bytes(body))
            finally:
                connection.close()
    except (OSError, http.client.HTTPException) as exc:
        raise ServiceError(502, "Could not fetch the website. Check the URL and try again.") from exc
    raise ServiceError(422, "The website redirected too many times.")


@dataclass(frozen=True)
class ScrapedPage:
    url: str
    title: str
    markdown: str
    links: list[str]


class WebsiteCrawler:
    def __init__(self, seed):
        self.seed = seed
        self.robots = {}

    def robots_for(self, url):
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in self.robots:
            response = fetch(f"{origin}/robots.txt", lambda candidate: same_site(self.seed, candidate))
            if response.status >= 500 or response.status in (401, 403, 429):
                raise ServiceError(502, "The website's robots.txt is unavailable or denies access. Try again later.")
            self.robots[origin] = Protego.parse(response.text() if response.status == 200 else "")
        return self.robots[origin]

    def allowed(self, url):
        return same_site(self.seed, url) and self.robots_for(url).can_fetch(url, AGENT)

    def links(self, base, values):
        allowed = {}
        for value in values:
            if not value or value.startswith("#"):
                continue
            try:
                url = normalize_url(urljoin(base, value))
            except (ValueError, ServiceError):
                continue
            if len(url) <= 2048 and same_site(self.seed, url) and not urlsplit(url).query:
                allowed[url] = None
        return list(allowed)

    def fetch_page(self, url):
        response = fetch(url, self.allowed)
        if response.status != 200:
            raise ServiceError(502, f"The page returned HTTP {response.status}.")
        if response.content_type not in ("text/html", "application/xhtml+xml", "text/plain", "text/markdown"):
            raise ServiceError(415, "This URL does not contain a supported text page.")
        return response

    def page_links(self, response, soup):
        return self.links(response.url, (anchor.get("href") for anchor in soup.select("a[href]")))

    def find_page_links(self, response):
        if response.content_type not in ("text/html", "application/xhtml+xml"):
            return []
        soup = BeautifulSoup(response.body, "html.parser", from_encoding=response.charset)
        return self.page_links(response, soup)

    def discover(self, limit, on_progress):
        """List eligible URLs using sitemaps and bounded same-site navigation."""
        on_progress(0)
        root = self.fetch_page(self.seed)
        urls = [self.seed]
        seen = {self.seed, root.url}
        truncated = False

        def add_candidates(links):
            nonlocal truncated
            for url in links:
                if url in seen or not self.allowed(url):
                    continue
                if len(urls) == limit:
                    truncated = True
                    break
                seen.add(url)
                urls.append(url)
            on_progress(len(urls))

        add_candidates(self.sitemap_links())
        sitemap_found_pages = len(urls) > 1
        add_candidates(self.find_page_links(root))
        cursor = 1
        while not sitemap_found_pages and cursor < len(urls) and len(urls) < limit:
            url = urls[cursor]
            cursor += 1
            try:
                response = self.fetch_page(url)
            except ServiceError:
                continue
            add_candidates(self.find_page_links(response))
        return urls, truncated

    def scrape(self, url, on_extract=lambda: None):
        response = self.fetch_page(url)
        on_extract()
        if response.content_type in ("text/plain", "text/markdown"):
            return ScrapedPage(response.url, response.url, response.text().strip(), [])
        soup = BeautifulSoup(response.body, "html.parser", from_encoding=response.charset)
        title = soup.title.get_text(" ", strip=True) if soup.title else response.url
        links = self.page_links(response, soup)
        for element in soup.select("script, style, noscript, nav, footer, aside, form, [hidden], [aria-hidden='true']"):
            if element.parent is not None:
                element.decompose()
        content = soup.find("main") or soup.find("article") or soup.body or soup
        markdown = MarkdownConverter(heading_style="ATX", strip=["img"]).convert_soup(content).strip()
        return ScrapedPage(response.url, (title or response.url)[:240], markdown, links)

    def sitemap_links(self):
        parts = urlsplit(self.seed)
        origin = f"{parts.scheme}://{parts.netloc}"
        advertised = list(self.robots_for(self.seed).sitemaps)
        pending = self.links(origin, [*advertised[:3], f"{origin}/sitemap.xml"])
        seen, pages = set(), []
        while pending and len(seen) < 4:
            url = pending.pop(0)
            if url in seen:
                continue
            seen.add(url)
            try:
                reply = fetch(url, lambda candidate: same_site(self.seed, candidate))
                if reply.status != 200 or b"<!DOCTYPE" in reply.body.upper() or b"<!ENTITY" in reply.body.upper():
                    continue
                document = ElementTree.fromstring(reply.body)
            except (ElementTree.ParseError, ServiceError):
                continue
            candidates = self.links(reply.url, (element.text for element in document.findall("./*/{*}loc")))
            if document.tag.rsplit("}", 1)[-1] == "sitemapindex":
                pending.extend(candidates[:4])
            else:
                pages.extend(candidates)
        return list(dict.fromkeys(pages))
