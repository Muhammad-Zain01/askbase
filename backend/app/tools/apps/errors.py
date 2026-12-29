"""What a service said, for an app module to explain. The service's own words are never kept."""

from langchain_core.tools import ToolException

from app.core.errors import ServiceError


# What the model reads after a call that failed.
TOOL_FAILED = ("Do not repeat the same call. Tell the user it did not work and what to check or send. "
               "Reply with kind='conversation' and no citations.")


class Declined(ServiceError):
    """The service works, and said no to this one request."""

    def __init__(self, detail: str):
        super().__init__(502, detail)


class Refused(Declined):
    """The service answered with a 4xx status."""

    def __init__(self, status: int):
        super().__init__(f"The service refused the request (HTTP {status}). "
                         "A value may be invalid or the record may already exist.")
        self.status = status


def is_down(error: ServiceError) -> bool:
    """Whether a failed call says that the service does not work, or no longer takes the key, for any request."""
    if isinstance(error, Refused):
        return error.status in (401, 402, 403, 408, 429)
    return error.status_code in (502, 504) and not isinstance(error, Declined)


class Unrecognized(ServiceError):
    """The answer is not the JSON this app returns."""

    def __init__(self):
        super().__init__(502, "The service returned an unexpected reply.")


class Notice(ToolException):
    """What the model should know about a call that gave no data. AskBase wrote the text, so it is passed on as it is."""
