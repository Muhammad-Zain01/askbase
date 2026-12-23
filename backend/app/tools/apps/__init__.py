"""External applications whose tools AskBase already knows. Connecting one asks for an address and a key, never for a
request. Each module supplies `NAME`, `definitions`, `reach`, `unstated` and `run`; everything around a call (address
checks, secrets, budgets, review and freezing) is shared with Custom APIs in `app/tools/remote.py`."""

from app.tools.apps import twenty

APPS = {"twenty": twenty}


def app_of(definition: dict):
    """The module that runs a definition, or None for a Custom API."""
    return APPS.get(definition.get("app", ""))
