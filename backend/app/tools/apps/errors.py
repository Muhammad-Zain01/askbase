"""What a service said, for an app module to explain. The service's own words are never kept."""

from langchain_core.tools import ToolException

from app.core.errors import ServiceError


class Refused(ServiceError):
    """The service answered with a 4xx status."""

    def __init__(self, status: int):
        super().__init__(502, f"The service refused the request (HTTP {status}). "
                              "A value may be invalid or the record may already exist.")
        self.status = status


class Unrecognized(ServiceError):
    """The answer is not the JSON this app returns."""

    def __init__(self):
        super().__init__(502, "The service returned an unexpected reply.")


class Notice(ToolException):
    """What the model should know about a call that gave no data. AskBase wrote the text, so it is passed on as it is."""
