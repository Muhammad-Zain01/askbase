"""Read-only clients for services that hold the team's documents.

Endpoints are fixed here. A key is only ever sent to its own service, and provider error text never leaves this file.
"""
import base64
import json
import re
from dataclasses import dataclass
from time import monotonic, time
from typing import Protocol
from urllib.parse import urlsplit

import httpx
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from app.core.errors import ServiceError
from app.services.document_service import extract_pages

MAX_RESULTS = 5
MAX_ANSWER = 2 * 1024 * 1024
MAX_DOWNLOAD = 10 * 1024 * 1024
TIMEOUT = 15


@dataclass(frozen=True)
class Found:
    """A search result. `kind` tells the reader how to fetch it, and `label` names it for people."""
    id: str
    title: str
    url: str | None
    modified: str
    kind: str
    label: str


class DocumentSource(Protocol):
    name: str

    def verify(self, key: str) -> tuple[str, bool]:
        """The account the key belongs to, and whether it can see any document."""

    def search(self, key: str, query: str) -> list[Found]: ...

    def read(self, key: str, document: Found) -> str: ...


def send(name: str, method: str, url: str, *, limit: int = MAX_ANSWER, **options) -> bytes:
    deadline = monotonic() + TIMEOUT + 5
    try:
        with httpx.stream(method, url, timeout=TIMEOUT, follow_redirects=False, **options) as response:
            status = response.status_code
            if status in (400, 401, 403):
                raise ServiceError(502, f"{name} refused access. Check the key and what is shared with it.")
            if status == 404:
                raise ServiceError(502, f"{name} could not find that document, or it is no longer shared.")
            if status == 429:
                raise ServiceError(502, f"{name} is limiting requests. Wait a minute and try again.")
            if status != 200:
                raise ServiceError(502, f"{name} is unavailable. Try again later.")
            data = bytearray()
            for part in response.iter_bytes(65536):
                data.extend(part)
                if len(data) > limit:
                    raise ServiceError(413, "That document is too large to read in chat.")
                if monotonic() > deadline:
                    raise ServiceError(504, f"{name} took too long to answer.")
            return bytes(data)
    except httpx.HTTPError as exc:
        raise ServiceError(502, f"Could not reach {name}. Try again later.") from exc


def send_json(name: str, method: str, url: str, **options) -> dict:
    try:
        payload = json.loads(send(name, method, url, **options))
    except ValueError as exc:
        raise ServiceError(502, f"{name} sent an unreadable answer.") from exc
    if not isinstance(payload, dict):
        raise ServiceError(502, f"{name} sent an unreadable answer.")
    return payload


def rows_of(payload: dict, field: str) -> list[dict]:
    """The rows that carry an ID safe to place in a URL."""
    rows = payload.get(field)
    return [row for row in rows if isinstance(row, dict) and isinstance(row.get("id"), str)
            and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", row["id"])] if isinstance(rows, list) else []


def safe_url(value) -> str | None:
    return value if isinstance(value, str) and len(value) <= 2000 and urlsplit(value).scheme == "https" else None


def clean_title(value) -> str:
    return (" ".join(value.split()) if isinstance(value, str) else "")[:200] or "Untitled"


class Notion:
    name = "Notion"
    base = "https://api.notion.com/v1"

    def call(self, key, method, path, **options):
        headers = {"Authorization": f"Bearer {key}", "Notion-Version": "2026-12-01"}
        return send_json(self.name, method, self.base + path, headers=headers, **options)

    def pages(self, key, query, size):
        body = {"filter": {"property": "object", "value": "page"}, "page_size": size}
        if query:
            body["query"] = query
        return [row for row in rows_of(self.call(key, "POST", "/search", json=body), "results") if not row.get("in_trash")]

    def verify(self, key):
        bot = self.call(key, "GET", "/users/me").get("bot")
        workspace = bot.get("workspace_name") if isinstance(bot, dict) else None
        return clean_title(workspace or "Notion workspace"), bool(self.pages(key, None, 1))

    @staticmethod
    def page_title(row):
        properties = row.get("properties")
        for item in properties.values() if isinstance(properties, dict) else ():
            if isinstance(item, dict) and isinstance(item.get("title"), list):
                return clean_title("".join(str(part.get("plain_text", "")) for part in item["title"] if isinstance(part, dict)))
        return clean_title(None)

    def search(self, key, query):
        return [Found(row["id"], self.page_title(row), safe_url(row.get("url")),
                      str(row.get("last_edited_time", ""))[:10], "page", "Notion page")
                for row in self.pages(key, query, MAX_RESULTS)[:MAX_RESULTS]]

    def read(self, key, document):
        text = self.call(key, "GET", f"/pages/{document.id}/markdown", limit=MAX_DOWNLOAD).get("markdown")
        return text if isinstance(text, str) else ""


OFFICE = "application/vnd.openxmlformats-officedocument."
# Google's own formats have no file to download, so each is exported to one the document readers understand.
EXPORTS = {
    "application/vnd.google-apps.document": ("Google Doc", ".txt", "text/plain"),
    "application/vnd.google-apps.presentation": ("Google Slides", ".txt", "text/plain"),
    "application/vnd.google-apps.spreadsheet": ("Google Sheet", ".xlsx", OFFICE + "spreadsheetml.sheet"),
}
FILES = {
    "application/pdf": ("PDF", ".pdf"),
    OFFICE + "wordprocessingml.document": ("Word file", ".docx"),
    OFFICE + "spreadsheetml.sheet": ("Excel file", ".xlsx"),
    OFFICE + "presentationml.presentation": ("PowerPoint file", ".pptx"),
    "text/csv": ("CSV file", ".csv"),
    "text/markdown": ("Markdown file", ".md"),
    "text/plain": ("Text file", ".txt"),
}
DRIVE_KINDS = {**EXPORTS, **FILES}


def service_account(key: str) -> tuple[str, rsa.RSAPrivateKey]:
    """The address and signing key in a Google service account's JSON file."""
    try:
        data = json.loads(key)
        email, private = data["client_email"], data["private_key"]
        if data["type"] != "service_account" or not re.fullmatch(r"[^\s@]+@[^\s@]+\.gserviceaccount\.com", email):
            raise ValueError
        signer = serialization.load_pem_private_key(private.encode(), password=None)
        if not isinstance(signer, rsa.RSAPrivateKey):
            raise ValueError
    except (ValueError, KeyError, TypeError, AttributeError, UnsupportedAlgorithm) as exc:
        raise ServiceError(422, "Paste the whole JSON key file of a Google service account.") from exc
    return email, signer


class GoogleDrive:
    name = "Google Drive"
    base = "https://www.googleapis.com/drive/v3/files"
    # The key file names a token address too. It is ignored: a signed request must only go to Google.
    token_url = "https://oauth2.googleapis.com/token"

    def authorize(self, key):
        email, signer = service_account(key)

        def encode(value: bytes) -> bytes:
            return base64.urlsafe_b64encode(value).rstrip(b"=")

        now = int(time())
        claims = {"iss": email, "scope": "https://www.googleapis.com/auth/drive.readonly", "aud": self.token_url,
                  "iat": now, "exp": now + 600}
        message = encode(b'{"alg":"RS256","typ":"JWT"}') + b"." + encode(json.dumps(claims).encode())
        signature = signer.sign(message, padding.PKCS1v15(), hashes.SHA256())
        token = send_json(self.name, "POST", self.token_url, data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": (message + b"." + encode(signature)).decode(),
        }).get("access_token")
        if not isinstance(token, str):
            raise ServiceError(502, f"{self.name} sent an unreadable answer.")
        return {"Authorization": f"Bearer {token}"}

    def files(self, key, condition, size):
        kinds = " or ".join(f"mimeType = '{kind}'" for kind in DRIVE_KINDS)
        payload = send_json(self.name, "GET", self.base, headers=self.authorize(key), params={
            "q": f"trashed = false and ({kinds})" + (f" and ({condition})" if condition else ""),
            "fields": "files(id,name,mimeType,modifiedTime,webViewLink)", "pageSize": size,
            "supportsAllDrives": "true", "includeItemsFromAllDrives": "true",
        })
        return [row for row in rows_of(payload, "files") if row.get("mimeType") in DRIVE_KINDS]

    def verify(self, key):
        return service_account(key)[0], bool(self.files(key, None, 1))

    def search(self, key, query):
        value = query.replace("\\", "\\\\").replace("'", "\\'")
        rows = self.files(key, f"name contains '{value}' or fullText contains '{value}'", MAX_RESULTS)
        return [Found(row["id"], clean_title(row.get("name")), safe_url(row.get("webViewLink")),
                      str(row.get("modifiedTime", ""))[:10], row["mimeType"], DRIVE_KINDS[row["mimeType"]][0])
                for row in rows[:MAX_RESULTS]]

    def read(self, key, document):
        url, params = f"{self.base}/{document.id}", {"alt": "media", "supportsAllDrives": "true"}
        if document.kind in EXPORTS:
            url, params = url + "/export", {"mimeType": EXPORTS[document.kind][2]}
        content = send(self.name, "GET", url, headers=self.authorize(key), params=params, limit=MAX_DOWNLOAD)
        pages = extract_pages("document" + DRIVE_KINDS[document.kind][1], content)
        return "\n\n".join(text for _, text in pages)


SOURCES: dict[str, DocumentSource] = {"notion": Notion(), "google_drive": GoogleDrive()}
