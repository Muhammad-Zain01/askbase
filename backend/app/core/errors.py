import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from openai import APIError, APIStatusError
from qdrant_client.http.exceptions import ResponseHandlingException, UnexpectedResponse

logger = logging.getLogger("uvicorn.error")


class ServiceError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


MODEL_ERROR_MESSAGES = {
    401: "The model provider rejected the API key. Check organization Settings.",
    402: "The model provider account has insufficient credits.",
    429: "The model provider rate limited the request. Try again shortly.",
}
DEFAULT_MODEL_ERROR = "The model provider request failed. Check the model and try again."
QDRANT_UNAVAILABLE = "Qdrant is unavailable. Check that Docker Compose is running."


KNOWN_ERRORS = (ServiceError, APIError, ResponseHandlingException, UnexpectedResponse)


def known_cause(error: BaseException) -> BaseException | None:
    """The first error in the chain of causes that this app knows how to describe. Libraries such as Ragas wrap
    the provider's error in their own exception, so the wrapper alone says nothing useful."""
    seen = 0
    while error is not None and seen < 8:
        if isinstance(error, KNOWN_ERRORS):
            return error
        error = error.__cause__ or error.__context__
        seen += 1
    return None


def safe_error_message(error: BaseException) -> str:
    """A message that is safe to store and show: it never includes provider text, prompts or credentials."""
    cause = known_cause(error)
    if isinstance(cause, ServiceError):
        return cause.detail
    if isinstance(cause, APIStatusError):
        return MODEL_ERROR_MESSAGES.get(cause.status_code, DEFAULT_MODEL_ERROR)
    if isinstance(cause, APIError):
        return "Could not reach the model provider. Check the network connection and try again."
    if isinstance(cause, (ResponseHandlingException, UnexpectedResponse)):
        return QDRANT_UNAVAILABLE
    return f"Unexpected {type(error).__name__}. Check the backend log."


def is_provider_outage(error: BaseException) -> bool:
    """True when the provider rejects every request alike (bad key, no credits, no access, no key set).

    Retrying other questions would fail the same way, so a job stops instead of recording one error per question.
    Libraries such as Ragas wrap the provider's error, so the chain of causes is searched too.
    """
    seen = 0
    while error is not None and seen < 8:
        if isinstance(error, APIStatusError) and error.status_code in (401, 402, 403):
            return True
        if isinstance(error, ServiceError) and error.status_code == 503:
            return True
        error = error.__cause__ or error.__context__
        seen += 1
    return False


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        detail = [{key: item[key] for key in ("loc", "msg", "type")} for item in error.errors()]
        return JSONResponse(status_code=422, content={"detail": detail})

    @app.exception_handler(ServiceError)
    async def service_error(request: Request, error: ServiceError):
        return JSONResponse(status_code=error.status_code, content={"detail": error.detail})

    @app.exception_handler(APIError)
    async def model_error(request: Request, error: APIError):
        status = getattr(error, "status_code", None)
        logger.warning("Model provider request failed type=%s status=%s", type(error).__name__, status)
        return JSONResponse(status_code=502, content={"detail": MODEL_ERROR_MESSAGES.get(status, DEFAULT_MODEL_ERROR)})

    async def database_error(request: Request, error: Exception):
        logger.warning("Qdrant request failed type=%s", type(error).__name__)
        return JSONResponse(status_code=503, content={"detail": QDRANT_UNAVAILABLE})

    app.add_exception_handler(ResponseHandlingException, database_error)
    app.add_exception_handler(UnexpectedResponse, database_error)
