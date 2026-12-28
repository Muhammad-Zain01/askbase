import logging
from collections.abc import Iterator
from typing import Literal
from uuid import uuid4

import httpx
from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from openai import APIConnectionError, APIError, APIStatusError, APITimeoutError
from pydantic import ValidationError
from qdrant_client.http.exceptions import ResponseHandlingException, UnexpectedResponse
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("uvicorn.error")


class ServiceError(Exception):
    """Application-owned text only. Never interpolate request data or an exception."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


# How long one answering turn may run before it is stopped.
TURN_SECONDS = 60
PUBLIC_FAILURE = "The assistant could not answer. Try again."
TIMEOUT = "The request timed out. It may have completed and been charged. Check its status before retrying."
VECTOR_ERRORS = (ResponseHandlingException, UnexpectedResponse)
TIMEOUT_ERRORS = (TimeoutError, APITimeoutError, httpx.TimeoutException)
KNOWN_ERRORS = (ServiceError, APIError, *VECTOR_ERRORS, *TIMEOUT_ERRORS)


def causes(error: BaseException) -> Iterator[BaseException]:
    """Bound traversal even for a malformed or cyclic SDK exception chain."""
    for _ in range(8):
        yield error
        next_error = error.__cause__ or error.__context__
        if next_error is None:
            return
        error = next_error


def known_cause(error: BaseException) -> BaseException | None:
    return next((item for item in causes(error) if isinstance(item, KNOWN_ERRORS)), None)


def provider_message(error: APIStatusError, role: str) -> str:
    if error.status_code == 401:
        return f"The {role} provider rejected the API key. Ask an admin to check organization Settings."
    if error.status_code == 402:
        return f"The {role} provider account has insufficient credits. Check the account before retrying."
    if error.status_code == 403:
        return f"The {role} provider denied access. Ask an admin to check the selected model and permissions."
    if error.status_code == 429:
        delay = error.response.headers.get("retry-after", "")
        # Only relay short, positive delta-seconds, never arbitrary header text.
        if len(delay) <= 5 and delay.isascii() and delay.isdigit() and 0 < int(delay) <= 86400:
            seconds = int(delay)
            wait = f"Wait {seconds} second{'s' if seconds != 1 else ''} before retrying."
        else:
            wait = "Try again shortly."
        return f"The {role} provider rate limited the request. {wait}"
    if error.status_code in (408, 504):
        return TIMEOUT
    return f"The {role} provider request failed. Check the selected model before retrying."


def safe_error_message(error: BaseException, *, role: Literal["model", "embedding"] = "model") -> str:
    """Map failures before persisting a job or sending a stream event or HTTP response."""
    cause = known_cause(error)
    if isinstance(cause, ServiceError):
        return cause.detail
    if isinstance(cause, TIMEOUT_ERRORS):
        return TIMEOUT
    if isinstance(cause, APIStatusError):
        return provider_message(cause, role)
    if isinstance(cause, APIError):
        return f"Could not reach the {role} provider. Check the network connection and try again."
    if isinstance(cause, VECTOR_ERRORS):
        return "The search index is unavailable. Ask an admin to check the index service."
    return "The operation failed. Check its status before you try again."


def failure_kind(error: BaseException) -> str:
    """Stable categories for metric recovery advice and internal diagnostic records."""
    cause = known_cause(error)
    if isinstance(cause, TIMEOUT_ERRORS):
        return "timeout"
    if isinstance(cause, APIStatusError) and cause.status_code == 429:
        return "rate_limit"
    if isinstance(cause, APIError):
        return "provider"
    if isinstance(cause, VECTOR_ERRORS):
        return "index"
    if isinstance(cause, ServiceError):
        return "application"
    if isinstance(error, ValidationError):
        return "invalid_output"
    return "unexpected"


def is_outage(error: BaseException) -> bool:
    """Whether the next request would fail in the same way: a refused key, no credits, an unknown model, a rate limit, or
    a service that is down. A timeout is not one, because it can be about a single request."""
    return any(
        isinstance(item, APIStatusError) and (item.status_code in (401, 402, 403, 404, 429) or item.status_code >= 500)
        or isinstance(item, APIConnectionError) and not isinstance(item, APITimeoutError)
        or isinstance(item, VECTOR_ERRORS)
        or isinstance(item, ServiceError) and item.status_code == 503
        for item in causes(error)
    )


def compatible_path(path: str) -> bool:
    return path == "/v1" or path.startswith("/v1/") or path.startswith("/api/v1/vapi/") or "/openai/v1/" in path


def compatible_error(status: int, detail: str) -> JSONResponse:
    status = 400 if status == 422 else status
    kind = {401: "authentication_error", 403: "permission_error", 429: "rate_limit_error"}.get(
        status, "server_error" if status >= 500 else "invalid_request_error")
    error = dict(message=PUBLIC_FAILURE if status >= 500 else detail, type=kind, code=kind, param=None)
    return JSONResponse(status_code=status, content={"error": error},
                        headers={"x-should-retry": "false", "Cache-Control": "no-store"})


def failure_response(path: str, error: Exception) -> JSONResponse:
    cause = known_cause(error)
    if isinstance(cause, ServiceError):
        status = cause.status_code
    elif isinstance(cause, VECTOR_ERRORS):
        status = 503
    elif isinstance(cause, (APIError, *TIMEOUT_ERRORS)):
        status = 502
    else:
        status = 500
    detail = safe_error_message(error)
    if status >= 500:
        logger.warning("Request failed reference=%s category=%s status=%d", uuid4().hex, failure_kind(error), status)
        if path.startswith(("/api/v1/public/", "/api/v1/responses")):
            detail = PUBLIC_FAILURE
    if compatible_path(path):
        return compatible_error(status, detail)
    return JSONResponse(status_code=status, content={"detail": detail})


class ErrorBoundary:
    """Contain unexpected request failures before the ASGI server logs a raw traceback."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def track(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, track)
        except Exception as error:
            if started:
                # A second status line would corrupt an open stream. Close it without exposing the cause.
                raise RuntimeError("Response interrupted after headers were sent.") from None
            await failure_response(scope["path"], error)(scope, receive, send)


def register_error_handlers(app: FastAPI) -> None:
    app.add_middleware(ErrorBoundary)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, error: HTTPException):
        if error.status_code in (404, 405) and compatible_path(request.url.path):
            response = compatible_error(error.status_code, "Unsupported API endpoint or method.")
            if error.headers and "Allow" in error.headers:
                response.headers["Allow"] = error.headers["Allow"]
            return response
        return await http_exception_handler(request, error)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        if compatible_path(request.url.path):
            return compatible_error(400, "Use one user text message and supported options only.")
        detail = [{key: item[key] for key in ("loc", "msg", "type")} for item in error.errors()]
        return JSONResponse(status_code=422, content={"detail": detail})

    @app.exception_handler(ServiceError)
    async def service_error(request: Request, error: ServiceError):
        return failure_response(request.url.path, error)
