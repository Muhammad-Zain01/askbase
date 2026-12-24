"""External applications whose tools AskBase already knows. Connecting one asks for an address and a key, never for a
request. Each module supplies `NAME`, `definitions`, `reach`, `unstated` and `run`; everything around a call (address
checks, secrets, budgets, review and freezing) is shared with Custom APIs in `app/tools/remote.py`. An app with a fixed
`URL` asks for a key only, and `ON` names what is on once it is connected. Monid's one definition is a switch over three
agent tools, which `app/tools/monid.py` binds."""

from app.tools.apps import monid, twenty

APPS = {"twenty": twenty, "monid": monid}


def app_of(definition: dict):
    """The module that runs a definition, or None for a Custom API."""
    return APPS.get(definition.get("app", ""))
