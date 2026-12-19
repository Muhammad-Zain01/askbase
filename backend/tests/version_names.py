from itertools import count

_numbers = count(1)


def named(note: str | None = None) -> dict:
    """A request body for a new version. Names are unique within an organization, so every call makes a new one."""
    return {"name": f"Version {next(_numbers)}", **({"note": note} if note else {})}

# What a version freezes when nothing else is chosen: its answers read the knowledge only.
DEFAULT_TOOLS = {"knowledge": True, "web": [], "web_call_limit": 3, "operations": []}
