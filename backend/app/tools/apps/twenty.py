"""Twenty CRM over its REST API. Paths, filters and fields are fixed here. The model fills typed values only."""

import asyncio
import re
import unicodedata
from collections.abc import Awaitable, Callable
from datetime import date, timedelta
from uuid import UUID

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
RECORDS = {
    "people": "The person's email address or full name, as written in the message.",
    "companies": "The company's domain or full name, as written in the message.",
    "opportunities": "The opportunity's full name, as written in the message.",
    "tasks": "The task's full title, as written in the message.",
    "notes": "The note's full title, as written in the message.",
}


def changes() -> dict:
    """Update and delete for each kind of record. `record` names the one to change and the server finds it. The other
    values are the new ones, and at least one is needed."""
    result = {}
    for target, (one, _) in OBJECTS.items():
        article = "an" if one[0] in "aeiou" else "a"
        record = {"record": {**TEXT, "description": RECORDS[target]}}
        fields = dict(OPERATIONS[f"create_{one}"][4])
        if target == "tasks":
            fields["status"] = STATUS
        result[f"update_{one}"] = (
            target, "update", f"Update {article} {one}",
            f"Change one {one} in the CRM. Name the {one} in record and give only the values to change.", record | fields, ("record",))
        result[f"delete_{one}"] = (
            target, "delete", f"Delete {article} {one}",
            f"Ask to delete one {one} from the CRM. Nothing is deleted until the user presses Delete on the card shown under the reply.",
            record, ("record",))
    return result


OPERATIONS |= changes()
METHODS = {"find": "GET", "create": "POST", "update": "PATCH", "delete": "DELETE"}
# The one tool visitors get too, on a channel whose version includes it.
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
            **({"confirm": True} if action == "delete" else {}),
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


def as_sent(name: str, value: str) -> str:
    """A value in the form the CRM gets."""
    return choice(value) if name in CHOICES else value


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
    if OPERATIONS[definition["operation"]][1] == "update" and len(args) < 2:
        return "Say what to change."
    if ("amount" in args) != ("currency" in args):
        return "An amount needs its currency."
    if "email" in args and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", args["email"]):
        return "Use a complete email address."
    try:
        if "query" in args:
            search(OPERATIONS[definition["operation"]][0], args["query"])
        if "record" in args:
            named(OPERATIONS[definition["operation"]][0], args["record"])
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


def escaped(value: str) -> str:
    return re.sub(r"([\\%_])", r"\\\1", value)


def contains(field: str, value: str) -> str:
    return f"{field}[ilike]:{quoted(f'%{escaped(value)}%')}"


def equals(field: str, value: str) -> str:
    """The whole value, in any letter case."""
    return f"{field}[ilike]:{quoted(escaped(value))}"


def website(value: str) -> str:
    return re.sub(r"^(https?://)?(www\.)?", "", value.strip().casefold()).rstrip("/")


def named(target: str, record: str) -> str:
    """Records this is the whole name, title, email address or domain of."""
    record = " ".join(record.split())
    if target == "people":
        if "@" in record:
            return equals("emails.primaryEmail", record)
        words = record.split()
        splits = [f"and({equals('name.firstName', ' '.join(words[:at]))},{equals('name.lastName', ' '.join(words[at:]))})"
                  for at in range(1, min(len(words), 9))]
        return f"or({','.join([equals('name.firstName', record), equals('name.lastName', record), *splits])})"
    if target == "companies" and "." in record and " " not in record:
        sites = [f"{start}{website(record)}{end}" for start in ("", "www.", "https://", "https://www.", "http://", "http://www.") for end in ("", "/")]
        return f"or({','.join([equals('name', record), *(equals('domainName.primaryLinkUrl', site) for site in sites)])})"
    return equals(OBJECTS[target][1][0], record)


def is_named(target: str, record: str, row: dict) -> bool:
    """The same rule as `named`, checked here on what came back, so a filter that was ignored changes nothing."""
    def plain(value):
        return unicodedata.normalize("NFC", " ".join(str(value or "").split())).casefold()

    wanted = plain(record)
    if target == "people":
        first, last = plain(inside(row, "name").get("firstName")), plain(inside(row, "name").get("lastName"))
        names = {plain(inside(row, "emails").get("primaryEmail")), first, last, f"{first} {last}".strip()}
    elif target == "companies":
        names = {plain(row.get("name"))}
        if website(record) == website(str(inside(row, "domainName").get("primaryLinkUrl") or "")):
            return True
    else:
        names = {plain(row.get(OBJECTS[target][1][0]))}
    return bool(wanted) and wanted in names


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


def merged(target: str, args: dict, row: dict) -> dict:
    """The JSON body of an update. Twenty stores some fields as a group, so the rest of a group is sent back as it was."""
    body = composed(target, args)
    kept = {"name": ("firstName", "lastName"), "emails": ("additionalEmails",), "phones": ("additionalPhones",),
            "domainName": ("secondaryLinks",)}
    for group, parts in kept.items():
        if isinstance(body.get(group), dict):
            body[group] = {key: value for key in parts if (value := inside(row, group).get(key)) is not None} | body[group]
    return body


def identity(target: str, row: dict) -> dict:
    """What tells a person which record this is."""
    fields = shown(target, row)
    return {key: fields[key] for key in ("name", "title", "email", "domain", "stage", "status", "dueDate", "created") if key in fields}


async def one(target: str, record: str, send: Send) -> tuple[dict | None, dict]:
    """The only record with this name, or why there is none to change."""
    reply = await send("GET", f"/rest/{target}", query={"limit": ROWS, "order_by": "createdAt[DescNullsLast]", "filter": named(target, record)})
    found = rows(reply, target)
    total = reply.get("totalCount")
    if len(found) == 1 and total in (None, 1) and is_named(target, record, found[0]) and valid_id(found[0].get("id")):
        return found[0], {}
    singular = OBJECTS[target][0]
    if not found:
        reply = await send("GET", f"/rest/{target}", query={"limit": ROWS, "order_by": "createdAt[DescNullsLast]", "filter": search(target, record)})
        found = rows(reply, target)
        note = f"No {singular} has exactly this name. Nothing was changed."
        note += " Ask whether one of these is meant." if found else ""
    else:
        note = f"More than one {singular} matches. Nothing was changed. Ask which one is meant, by email address, domain or full name."
    return None, {"changed": False, "note": note, "matches": [identity(target, row) for row in found[:ROWS]]}


def valid_id(value) -> bool:
    try:
        return isinstance(value, str) and str(UUID(value)) == value.lower()
    except ValueError:
        return False


async def remove(target: str, identifier: str, send: Send) -> None:
    """The only place a delete is built: always one record, always one Twenty keeps and can restore."""
    if target not in OBJECTS or not valid_id(identifier):
        raise ServiceError(409, "This record cannot be deleted from here.")
    await send("DELETE", f"/rest/{target}/{identifier}", query={"soft_delete": "true"})


async def delete(definition: dict, pending: dict, send: Send) -> None:
    """A delete the user pressed the button for. The record must still be the one the card showed."""
    target = OPERATIONS[definition["operation"]][0]
    if not valid_id(pending["id"]):
        raise ServiceError(409, "This record cannot be deleted from here.")
    found = rows(await send("GET", f"/rest/{target}", query={"limit": 1, "filter": f'id[eq]:{quoted(pending["id"])}'}), target)
    if len(found) != 1 or found[0].get("id") != pending["id"] or identity(target, found[0]) != pending["record"]:
        raise ServiceError(409, "This record changed or no longer exists. Nothing was deleted. Ask again to see it as it is now.")
    await remove(target, pending["id"], send)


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
    if action in ("update", "delete"):
        row, refusal = await one(target, args["record"], send)
        if row is None:
            return refusal
        if action == "delete":
            # Nothing is sent. The caller shows the card and keeps the id.
            return {"confirm": {"id": row["id"], "record": identity(target, row)}}
        values = {key: value for key, value in args.items() if key != "record"}
        await send("PATCH", f"/rest/{target}/{row['id']}", body=merged(target, values, row))
        return accepted(singular, args, identity(target, row))
    # Any accepted answer is a success. Only what the user gave is repeated, so a reply cannot add to it.
    await send("POST", f"/rest/{target}", body=composed(target, args))
    return accepted(singular, args)


def accepted(singular: str, args: dict, record: dict | None = None) -> dict:
    """What the assistant reads after a change. `record` is the one that was updated."""
    if record is None:
        return {"created": singular, **args}
    return {"updated": singular, "record": record, "new_values": {key: value for key, value in args.items() if key != "record"}}


def practised(definition: dict, args: dict) -> dict:
    """What `run` returns for a change that works, for a test that sends nothing. No record is looked up, so the one to
    change is shown as the user named it."""
    target, action, *_ = OPERATIONS[definition["operation"]]
    singular, fields = OBJECTS[target]
    if action == "create":
        return accepted(singular, args)
    record = args["record"]
    if target == "people":
        named_by = "email" if "@" in record else "name"
    else:
        named_by = "domain" if target == "companies" and "." in record and " " not in record else fields[0]
    if action == "delete":
        return {"confirm": {"id": "", "record": {named_by: record}}}
    return accepted(singular, args, {named_by: record})
