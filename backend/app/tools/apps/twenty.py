"""Twenty CRM over its REST API. Paths, filters and fields are fixed here. The model fills typed values only."""

import asyncio
import re
from collections.abc import Awaitable, Callable
from datetime import date, timedelta

from app.core.errors import ServiceError
from app.tools.apps.errors import Refused, Unrecognized
from app.tools.stated import stated

NAME = "Twenty"
ROWS = 5
# Sends one request to a path below the connection's address and returns the JSON reply.
Send = Callable[..., Awaitable[object]]

TEXT = {"type": "string", "minLength": 1, "maxLength": 200}
LONG = {"type": "string", "minLength": 1, "maxLength": 500}
DATE = {"type": "string", "minLength": 10, "maxLength": 10, "description": "As YYYY-MM-DD, only for a date the user wrote."}
SYMBOLS = {"USD": "$", "EUR": "€", "GBP": "£", "JPY": "¥", "INR": "₹"}
MONTHS = ("january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december")

# The path and reply key of each object, its name in a sentence, and the fields a search looks in.
OBJECTS = {
    "people": ("person", ("name.firstName", "name.lastName")),
    "companies": ("company", ("name",)),
    "opportunities": ("opportunity", ("name",)),
    "tasks": ("task", ("title",)),
    "notes": ("note", ("title",)),
}
CHOICES = {"stage", "status"}
DATES = {"closeDate", "dueDate"}

STAGE = {**TEXT, "maxLength": 60, "description": "Such as NEW, SCREENING, MEETING, PROPOSAL or CUSTOMER."}
STATUS = {**TEXT, "maxLength": 60, "description": "TODO, IN_PROGRESS or DONE."}

# operation: (object, action, label, description, parameters, required)
OPERATIONS = {
    "find_people": ("people", "find", "Find people", "Find people in the CRM by name or email address. Leave query out for the most recent.",
                    {"query": {**TEXT, "description": "A name or email address from the message."}}, ()),
    "create_person": ("people", "create", "Create a person", "Add a person to the CRM. Requires the first name, last name and email address.",
                      {"firstName": TEXT, "lastName": TEXT, "email": TEXT, "phone": {**TEXT, "description": "With its country code, as in +47."}, "jobTitle": TEXT},
                      ("firstName", "lastName", "email")),
    "find_companies": ("companies", "find", "Find companies", "Find companies in the CRM by name or website domain. Leave query out for the most recent.",
                       {"query": {**TEXT, "description": "A company name or domain from the message."}}, ()),
    "create_company": ("companies", "create", "Create a company", "Add a company to the CRM.", {"name": TEXT, "domain": TEXT}, ("name",)),
    "find_opportunities": ("opportunities", "find", "Find opportunities", "Find sales opportunities by name or stage. Leave both out for the most recent.",
                           {"query": {**TEXT, "description": "An opportunity name from the message."}, "stage": STAGE}, ()),
    "create_opportunity": ("opportunities", "create", "Create an opportunity", "Add a sales opportunity. An amount needs its currency.",
                           {"name": TEXT, "amount": {"type": "number", "minimum": 0, "maximum": 1_000_000_000},
                            "currency": {"type": "string", "minLength": 3, "maxLength": 3, "description": "Three-letter code, such as USD."},
                            "stage": STAGE, "closeDate": DATE}, ("name",)),
    "find_tasks": ("tasks", "find", "Find tasks", "Find CRM tasks by title or status. Leave both out for the most recent.",
                   {"query": {**TEXT, "description": "Words of a task title from the message."}, "status": STATUS}, ()),
    "create_task": ("tasks", "create", "Create a task", "Add a task to the CRM.", {"title": TEXT, "details": LONG, "dueDate": DATE}, ("title",)),
    "find_notes": ("notes", "find", "Find notes", "Find CRM notes by title. Leave query out for the most recent.",
                   {"query": {**TEXT, "description": "Words of a note title from the message."}}, ()),
    "create_note": ("notes", "create", "Create a note", "Add a note to the CRM. It is not linked to a record.", {"title": TEXT, "text": LONG}, ("title", "text")),
}
METHODS = {"find": "GET", "create": "POST"}
# The one tool an administrator may also offer to visitors.
OPTIONAL = {"create_person"}


def definitions(url: str) -> dict[str, dict]:
    """Every operation for one Twenty address. A definition is what gets reviewed and frozen, so `version` changes
    whenever the code would send something else for it."""
    return {
        name: {
            "app": "twenty", "version": 1, "label": label, "group": target.capitalize(),
            "audience": "optional" if name in OPTIONAL else "workspace",
            "description": description,
            "parameters": {"type": "object", "properties": parameters, "required": list(required)},
            "fields": [], "operation": name,
            "request": {"method": METHODS[action], "url": url, "query": [], "body": [], "headers": ["Authorization"]},
        }
        for name, (target, action, label, description, parameters, required) in OPERATIONS.items()
    }


async def reach(send: Send) -> dict[str, bool]:
    """Which objects the key can read. Nothing is created. Raises when it is not Twenty or the key is refused."""
    async def read(target):
        rows(await send("GET", f"/rest/{target}", query={"limit": 1}), target)

    results = await asyncio.gather(*(read(target) for target in OBJECTS), return_exceptions=True)
    failures = [result for result in results if isinstance(result, BaseException)]
    for failure in failures:
        if not isinstance(failure, ServiceError):
            raise failure
    if len(failures) == len(OBJECTS):
        if all(isinstance(failure, Refused) and failure.status in (401, 403) for failure in failures):
            raise ServiceError(422, "Twenty refused this API key. Check the key and what its role can read.")
        if any(isinstance(failure, (Refused, Unrecognized)) for failure in failures):
            raise ServiceError(422, "This address did not answer like Twenty. Enter the base URL you open Twenty with, "
                                    "or https://api.twenty.com for Twenty Cloud.")
        if any(failure.status_code == 422 for failure in failures):
            raise ServiceError(422, "AskBase cannot use a private network address. Use a public HTTPS address for Twenty.")
        raise ServiceError(502, "Could not reach Twenty at this address. Check that it is running and publicly reachable.")
    return {target: not isinstance(result, BaseException) for target, result in zip(OBJECTS, results, strict=True)}


def rows(reply, target) -> list[dict]:
    data = reply.get("data") if isinstance(reply, dict) else None
    found = data.get(target) if isinstance(data, dict) else None
    if not isinstance(found, list) or not all(isinstance(row, dict) for row in found):
        raise Unrecognized()
    return found


# What the user has to have written.

def choice(value: str) -> str:
    return re.sub(r"[\s-]+", "_", value.strip()).upper()


def day(value: str) -> date | None:
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def date_stated(value: str, source: str) -> bool:
    """The user wrote this day: in full as YYYY-MM-DD, or as a day and month name with its year. Without a year it is
    the next such day."""
    chosen = day(value)
    if chosen is None:
        return False
    if stated(value, source):
        return True
    month = MONTHS[chosen.month - 1]
    names = rf"(?:{month}|{month[:3]}|{month[:4]})\.?"
    number = rf"0?{chosen.day}(?:st|nd|rd|th)?"
    if not re.search(rf"\b(?:{number}\s+(?:of\s+)?{names}|{names}\s+{number})(?!\w)", source, re.IGNORECASE):
        return False
    years = re.findall(r"(?<!\d)(?:19|20)\d\d(?!\d)", source)
    today = date.today()
    return str(chosen.year) in years if years else today <= chosen <= today + timedelta(days=366)


def unstated(definition: dict, args: dict, sources: list[str]) -> bool:
    """Whether any value to send is not one the user wrote. A search by stage or status names no record, so the model
    may choose it."""
    search = definition["request"]["method"] == "GET"

    def written(name, value, source):
        if name in CHOICES:
            return stated(choice(value).replace("_", " "), source) or stated(value, source)
        if name in DATES:
            return date_stated(value, source)
        if name == "currency":
            return stated(value, source) or SYMBOLS.get(value.upper(), "\0") in source
        if name == "amount":
            return stated(value, re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", re.sub(r"[$€£¥₹]", " ", source)))
        return stated(value, source)

    return any(not any(written(name, value, source) for source in sources)
               for name, value in args.items() if not (search and name in CHOICES))


def problem(definition: dict, args: dict) -> str | None:
    """What is wrong with values that are typed correctly, checked before anything is sent."""
    if any(any(ord(c) < 32 and c not in "\n\t" for c in value) for value in args.values() if isinstance(value, str)):
        return "Use plain text."
    if any(name in args and not re.fullmatch(r"[A-Z][A-Z0-9_]*", choice(args[name])) for name in CHOICES):
        return "Use one of the stages or statuses in Twenty."
    if any(name in args and day(args[name]) is None for name in DATES):
        return "Use a real date."
    if ("amount" in args) != ("currency" in args):
        return "An amount needs its currency."
    if "email" in args and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", args["email"]):
        return "Use a complete email address."
    try:
        if "query" in args:
            search(OPERATIONS[definition["operation"]][0], args["query"])
    except ValueError as exc:
        return str(exc)
    return None


# Reading.

def quoted(value: str) -> str:
    """A value Twenty's filter reads as text only. Inside a quote it ends at the same quote and nowhere else."""
    if not ('"' in value and "'" in value):
        mark = "'" if '"' in value else '"'
        return mark + value + mark
    raise ValueError("Search without quotation marks.")


def contains(field: str, value: str) -> str:
    pattern = re.sub(r"([\\%_])", r"\\\1", value)
    return f"{field}[ilike]:{quoted(f'%{pattern}%')}"


def search(target: str, query: str) -> str:
    """Records whose name or title holds every word, or whose email address or domain holds the text."""
    query = " ".join(query.split())
    if target == "people" and "@" in query:
        return contains("emails.primaryEmail", query)
    fields = OBJECTS[target][1]
    every = [f"or({','.join(contains(field, word) for field in fields)})" for word in query.split()[:8]]
    name = f"and({','.join(every)})"
    if target == "companies" and "." in query and " " not in query:
        domain = re.sub(r"^(https?://)?(www\.)?", "", query.casefold()).split("/")[0]
        return f"or({name},{contains('domainName.primaryLinkUrl', domain)})"
    return name


def short(value, size=300):
    """A scalar worth showing, cut to a bounded length."""
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return None
    if isinstance(value, str):
        value = value.strip()
        return (value if len(value) <= size else value[:size] + "…") or None
    return value


def inside(row: dict, key: str) -> dict:
    value = row.get(key)
    return value if isinstance(value, dict) else {}


def shown(target: str, row: dict) -> dict:
    """The fields of one record the assistant is given. Nothing else in a reply leaves this module."""
    if target == "people":
        name, phones = inside(row, "name"), inside(row, "phones")
        fields = {
            "name": " ".join(filter(None, (short(name.get("firstName")), short(name.get("lastName"))))),
            "email": short(inside(row, "emails").get("primaryEmail")),
            "phone": " ".join(str(part) for part in (short(phones.get("primaryPhoneCallingCode")), short(phones.get("primaryPhoneNumber"))) if part)
            if phones.get("primaryPhoneNumber") else None,
            "jobTitle": short(row.get("jobTitle")),
        }
    elif target == "companies":
        address = inside(row, "address")
        fields = {
            "name": short(row.get("name")), "domain": short(inside(row, "domainName").get("primaryLinkUrl")),
            "city": short(address.get("addressCity")), "country": short(address.get("addressCountry")),
        }
    elif target == "opportunities":
        amount = inside(row, "amount")
        try:
            value = int(amount["amountMicros"]) / 1_000_000
        except (KeyError, TypeError, ValueError):
            value = None
        fields = {
            "name": short(row.get("name")), "stage": short(row.get("stage")),
            "amount": value and f"{value:,.2f} {short(amount.get('currencyCode')) or ''}".strip(),
            "closeDate": (short(row.get("closeDate")) or "")[:10],
        }
    else:
        body = short(inside(row, "bodyV2").get("markdown"), 900)
        fields = {"title": short(row.get("title")), "text" if target == "notes" else "details": body}
        if target == "tasks":
            fields |= {"status": short(row.get("status")), "dueDate": (short(row.get("dueAt")) or "")[:10]}
    fields["created"] = (short(row.get("createdAt")) or "")[:10]
    return {key: value for key, value in fields.items() if value}


# Writing.

def composed(target: str, args: dict) -> dict:
    """The JSON body for values the user stated."""
    noon = "T12:00:00.000Z"  # The same day in every time zone from -12 to +11.
    body: dict = {}
    if target == "people":
        name = {key: args[key] for key in ("firstName", "lastName") if key in args}
        body = {"name": name} if name else {}
        if "email" in args:
            body["emails"] = {"primaryEmail": args["email"]}
        if "phone" in args:
            body["phones"] = {"primaryPhoneNumber": args["phone"]}
    elif target == "companies" and "domain" in args:
        body["domainName"] = {"primaryLinkUrl": args["domain"]}
    elif target == "opportunities":
        if "amount" in args:
            body["amount"] = {"amountMicros": round(args["amount"] * 1_000_000), "currencyCode": args["currency"].upper()}
        if "closeDate" in args:
            body["closeDate"] = args["closeDate"] + noon
    elif target == "tasks" and "dueDate" in args:
        body["dueAt"] = args["dueDate"] + noon
    for key in ("text", "details"):
        if key in args:
            body["bodyV2"] = {"markdown": args[key]}
    body |= {key: args[key] for key in ("name", "title", "jobTitle") if key in args}
    body |= {key: choice(args[key]) for key in CHOICES if key in args}
    return body


async def run(definition: dict, args: dict, send: Send) -> dict:
    """One approved call. The definition says which operation; its saved address is applied by `send`."""
    target, action, *_ = OPERATIONS[definition["operation"]]
    singular, _ = OBJECTS[target]
    if action == "find":
        filters = [f"{key}[eq]:{quoted(choice(args[key]))}" for key in sorted(CHOICES) if key in args]
        if "query" in args:
            filters.append(search(target, args["query"]))
        query = {"limit": ROWS, "order_by": "createdAt[DescNullsLast]"}
        if filters:
            query["filter"] = filters[0] if len(filters) == 1 else f"and({','.join(filters)})"
        reply = await send("GET", f"/rest/{target}", query=query)
        found = rows(reply, target)[:ROWS]
        total = reply.get("totalCount")
        total = total if type(total) is int and total >= len(found) else len(found)
        result: dict = {"found": total, target: [shown(target, row) for row in found]}
        if total > len(found):
            result["note"] = f"Only the {len(found)} most recent are shown."
        return result
    # Any accepted answer is a success. Only what the user gave is repeated, so a reply cannot add to it.
    await send("POST", f"/rest/{target}", body=composed(target, args))
    return {"created": singular, **args}
