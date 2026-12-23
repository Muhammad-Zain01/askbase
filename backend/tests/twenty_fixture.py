"""Twenty's REST API as AskBase sees it. Reply shapes, statuses, quoting and filter rules follow Twenty 2.74's own server
code (`engine/api/rest`). People are invented and nothing reaches a network."""
import json
import re
from copy import deepcopy
from urllib.parse import parse_qs
from uuid import uuid4

import httpx

URL = "https://crm.example.org"
KEY = "fixture-twenty-key"
SINGULAR = {"people": "Person", "companies": "Company", "opportunities": "Opportunity", "tasks": "Task", "notes": "Note"}


def person(first, last, email, **extra):
    return {"name": {"firstName": first, "lastName": last}, "emails": {"primaryEmail": email, "additionalEmails": None},
            "phones": {"primaryPhoneNumber": "", "primaryPhoneCallingCode": "", "primaryPhoneCountryCode": "", "additionalPhones": None},
            "jobTitle": None, "createdBy": {"name": "private-author"}, "avatarUrl": "private-avatar", **extra}


def parse(text):
    """A filter as Twenty reads it: a quote opens only after `:`, `[` or `,` and ends at the same quote."""
    if match := re.fullmatch(r"(or|and)\((.+)\)", text, re.DOTALL):
        parts, depth, quote, current, before = [], 0, None, "", ""
        for c in match[2]:
            if quote:
                quote = None if c == quote else quote
            elif c in "\"'" and before in (":", "[", ","):
                quote = c
            elif c in "([":
                depth += 1
            elif c in ")]":
                depth -= 1
            if c == "," and not depth and not quote:
                parts.append(current)
                current = ""
            else:
                current += c
            before = c
        return match[1], [parse(part) for part in [*parts, current]]
    field, comparator, value = re.fullmatch(r"([^\[]+)\[(\w+)\]:(.+)", text, re.DOTALL).groups()
    return comparator, field, value[1:-1] if value[0] in "\"'" else value


def matches(row, rule):
    if rule[0] in ("and", "or"):
        return (all if rule[0] == "and" else any)(matches(row, part) for part in rule[1])
    comparator, field, value = rule
    for key in field.split("."):
        row = (row or {}).get(key)
    if comparator == "eq":
        return row == value
    assert comparator == "ilike"
    pattern = "".join(re.escape(part[1]) if part[0] == "\\" else {"%": ".*", "_": "."}.get(part, re.escape(part))
                      for part in re.findall(r"\\.|.", value, re.DOTALL))
    return re.fullmatch(pattern, row or "", re.IGNORECASE | re.DOTALL) is not None


class FakeTwenty:
    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.records = {target: [] for target in SINGULAR}
        self.denied: set[str] = set()
        self.fail: list = []  # Answers given instead, in order: a response or an exception.
        self.deleted: list[str] = []

    def add(self, target, row, day="2026-12-01"):
        row = {"id": str(uuid4()), "createdAt": day + "T10:00:00.000Z", "deletedAt": None, **deepcopy(row)}
        self.records[target].append(row)
        return row

    @property
    def writes(self):
        return [request for request in self.requests if request.method != "GET"]

    def __call__(self, request):
        self.requests.append(request)
        if self.fail:
            answer = self.fail.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer
        path = request.url.path.removeprefix("/rest/").split("/")
        target = path[0]
        if request.headers.get("authorization") != f"Bearer {KEY}" or target in self.denied:
            return httpx.Response(403, json={"statusCode": 403, "messages": ["Forbidden resource"], "error": "Forbidden"})
        query = {key: values[0] for key, values in parse_qs(request.url.query.decode()).items()}
        live = [row for row in self.records[target] if not row["deletedAt"]]
        if request.method == "GET":
            if "filter" in query:
                live = [row for row in live if matches(row, parse(query["filter"]))]
            live.sort(key=lambda row: row["createdAt"], reverse=True)
            return httpx.Response(200, json={"data": {target: live[:int(query.get("limit", 60))]}, "totalCount": len(live), "pageInfo": {}})
        if request.method == "POST":
            row = self.add(target, json.loads(request.content))
            return httpx.Response(201, json={"data": {"create" + SINGULAR[target]: row}})
        assert len(path) == 2, "a change without a record id would touch every record"
        row = next(row for row in live if row["id"] == path[1])
        if request.method == "PATCH":
            for key, value in json.loads(request.content).items():
                row[key] = value
            return httpx.Response(200, json={"data": {"update" + SINGULAR[target]: row}})
        assert request.method == "DELETE" and query == {"soft_delete": "true"}, "anything else deletes for good"
        row["deletedAt"] = "2026-12-23T10:00:00.000Z"
        self.deleted.append(row["id"])
        return httpx.Response(200, json={"data": {"delete" + SINGULAR[target]: {"id": row["id"]}}})
