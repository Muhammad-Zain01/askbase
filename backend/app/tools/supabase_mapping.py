"""Compile a reviewed definition once. Preview and dispatch use the same projection and bindings."""
import json
import math
import re
from datetime import date, datetime
from uuid import UUID, uuid4

from app.core.errors import ServiceError
from app.schemas.supabase import Spec
from app.tools.remote import input_model

READS = {"select", "count"}
RANGES = {"integer", "number", "decimal", "date", "timestamp"}


def require(condition, message="Check the selected fields, values and filters."):
    if not condition:
        raise ServiceError(422, message)


def scalar(c, v, *, output=False):
    kind = c.type
    if v is None:
        return output and c.nullable
    if kind == "integer":
        return type(v) is int and abs(v) < 2**53
    if kind == "number":
        return type(v) in (int, float) and abs(v) < 2**53 and math.isfinite(v)
    if kind == "boolean":
        return type(v) is bool
    if not isinstance(v, str) or len(v) > (8000 if output else 500) or re.search(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", v):
        return False
    try:
        if kind == "date":
            return date.fromisoformat(v).isoformat() == v
        if kind == "timestamp":
            return bool(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:\d\d)", v)
                        and datetime.fromisoformat(v).tzinfo)
        if kind == "decimal":
            return bool(re.fullmatch(r"-?\d{1,30}(\.\d{1,18})?", v))
        if kind == "uuid":
            return str(UUID(v)) == v.lower()
        return kind == "text" or (kind == "enum" and v in c.choices)
    except ValueError:
        return False


def compatible(target, live):
    if not live:
        return False
    saved = target.model_dump()
    current = live.model_dump()
    columns = saved.pop("columns")
    available = current.pop("columns")
    return (saved == current and all(c in available for c in columns)
            and all(not c["required"] or c in columns for c in available))


def compile_spec(spec, binding):
    obj = spec.target
    action = obj.action
    write = action not in READS
    cols = {c.name: c for c in obj.columns}
    require(len(cols) == len(obj.columns))
    require((action == "rpc") == (obj.kind == "function") and (not write or obj.kind != "view"))
    require(not spec.channels or (obj.public and spec.public_review and action not in ("count", "update")),
            "Review the public inputs and outputs for an approved Web chat or Widget operation.")
    require(action != "update" or not spec.members, "Updates are restricted to administrators.")
    require(len(set(spec.fields)) == len(spec.fields) and all(f in cols and cols[f].output for f in spec.fields))
    require((action != "select" or spec.fields) and (action != "count" or not spec.fields))
    require(spec.order is None or (action == "select" and spec.order in spec.fields))
    properties, required, assignments, mandatory = {}, [], set(), set()
    unique = False
    used = set(spec.fields)
    seen = set()
    for m in spec.mappings:
        require(m.name in cols and (m.name, m.op) not in seen)
        seen.add((m.name, m.op))
        c = cols[m.name]
        used.add(c.name)
        require((m.parameter is None) != (m.fixed is None))
        if m.op == "value":
            require(write and c.input and not c.generated and not (c.unique and action != "rpc"))
            require(not re.search(r"(^|_)(owner|org|organization|role|permissions?|user|account|admin|tenant)(_|$)", c.name, re.I))
            assignments.add(c.name)
            if m.required:
                mandatory.add(c.name)
        else:
            require((not write or action == "update") and c.filter and (m.op == "eq" or c.type in RANGES))
            unique |= c.unique and m.op == "eq" and m.required
        if m.parameter:
            require(m.parameter not in properties and not (write and c.type == "boolean"))
            prop = {"type": c.type if c.type in ("integer", "number", "boolean") else "string",
                    "description": c.name.replace("_", " ") + " (" + c.type + ")"}
            if c.type == "enum":
                prop["enum"] = c.choices
            properties[m.parameter] = prop
            if m.required:
                required.append(m.parameter)
        else:
            require(m.required and scalar(c, m.fixed))
    require(len(properties) <= 12 and sum(m.op != "value" for m in spec.mappings) <= 12)
    require(all(not c.required or c.name in mandatory for c in cols.values()), "Map every required input.")
    require(not write or assignments, "Choose at least one field to set.")
    require(action != "update" or unique, "Use a required equality filter on a unique key.")
    require(not (action == "count" or (action == "select" and spec.channels)) or
            any(m.op != "value" and m.required for m in spec.mappings), "Add a required filter.")
    schema = {"type": "object", "properties": properties, "required": required}
    try:
        input_model(schema)
    except (TypeError, ValueError, KeyError):
        raise ServiceError(422, "Choose valid parameter names and types.") from None
    normalized = spec.model_dump()
    normalized["target"]["columns"] = [c.model_dump() for c in obj.columns if c.name in used]
    return {"format": 1, "binding": binding, "review": uuid4().hex, "effect": "write" if write else "read",
            "description": spec.guidance.strip() or f"{action.capitalize()} for {spec.label}.",
            "parameters": schema, "spec": normalized}


def payload(definition, args, *, public=False, partial=False):
    spec = Spec.model_validate(definition["spec"])
    cols = {c.name: c for c in spec.target.columns}
    require(args.keys() <= definition["parameters"]["properties"].keys())
    filters, values = [], {}
    for m in spec.mappings:
        if m.parameter and m.parameter not in args:
            require(partial or not m.required, "Supply every required input.")
            continue
        value = args[m.parameter] if m.parameter else m.fixed
        require(scalar(cols[m.name], value), "Supply values matching the approved types.")
        if m.op == "value":
            values[m.name] = value
        else:
            filters.append({"name": m.name, "op": m.op, "value": value})
    require(partial or definition["effect"] == "read" or values, "Supply a value to change.")
    return dict(target=spec.target.model_dump(), fields=spec.fields, values=values, filters=filters,
                order=spec.order, limit=spec.limit, audience="public" if public else "workspace")


def checked_rows(definition, result):
    spec = Spec.model_validate(definition["spec"])
    cols = {c.name: c for c in spec.target.columns}
    if spec.target.action == "count":
        if len(result.rows) == 1 and not result.more and set(result.rows[0]) == {"count"}:
            count = result.rows[0]["count"]
            if type(count) is int and 0 <= count < 2**53:
                return result.model_dump()
    elif len(result.rows) <= spec.limit and (definition["effect"] == "read" or (len(result.rows) == 1 and not result.more)):
        if all(set(row) == set(spec.fields) and all(scalar(cols[f], v, output=True) for f,v in row.items())
               for row in result.rows):
            if definition["effect"] == "read" or len(json.dumps(result.rows).encode()) <= 4096:
                return result.model_dump()
    raise ServiceError(502, "The gateway did not return the approved fields.")
