"""Compile an approved source into a narrower local contract and resolve each request from scratch."""
import json
import math
import re
from copy import deepcopy
from typing import Literal
from uuid import uuid4

from pydantic import Field, ValidationError

from app.core.errors import ServiceError
from app.schemas.connectors import Parameter, StrictInput
from app.tools import api_request, remote_scope
from app.tools.remote_schema import input_model


class Binding(StrictInput):
    source: Literal["user", "locked", "organization", "actor", "omit"]
    value: object = None
    choices: list[str] | None = Field(None, min_length=1, max_length=32)
    max_length: int | None = Field(None, ge=1, le=500)


class Mapping(StrictInput):
    source: str = Field(min_length=1, max_length=128)
    model: str = Field(pattern=r"^[A-Za-z][A-Za-z0-9_]{1,47}$")
    label: str = Field(min_length=1, max_length=80)
    description: str = Field(min_length=3, max_length=400)
    bindings: dict[Parameter, Binding] = Field(max_length=12)
    fields: list[Parameter] = Field(min_length=1, max_length=20)
    limit: int = Field(1, ge=1, le=20)
    text: bool = False
    members: bool = False
    channels: list[str] = Field(default_factory=list, max_length=64)


def check(ok, message="Check the selected fields and input restrictions."):
    if not ok:
        raise ServiceError(422, message)


def fingerprint(grant):
    return remote_scope.digest(grant.model_dump(exclude={"records"}))


def validate(schema, args, *, partial=False):
    try:
        model = input_model(dict(schema, required=[]) if partial else schema)
        return model.model_validate(args).model_dump(exclude_unset=True)
    except ValidationError as exc:
        keys = {str(e["loc"][0]) for e in exc.errors() if e["loc"] and e["loc"][0] in schema["properties"]}
        raise ServiceError(422, "Check the input values" + (" for " + ", ".join(sorted(keys)) if keys else "") + ".") from None
    except (TypeError, ValueError, KeyError, OverflowError):
        raise ServiceError(422, "Unsupported parameter schema.") from None


def compile_tool(item, spec, review):
    source = item.inventory.get(spec.source)
    check(source is not None and not item.suspended, "Refresh this connection before configuring tools.")
    grant = remote_scope.require(remote_scope.grant_for(review, spec.source, source))
    schema = source["parameters"]
    check(spec.label.strip() and spec.description.strip() and spec.bindings.keys() == schema.get("properties", {}).keys())
    check(len(set(spec.fields)) == len(spec.fields) and set(spec.fields) <= grant.fields.keys())
    check(not spec.text or (item.kind == "mcp" and grant.text_limit and spec.fields == ["text"]))
    check(not spec.channels or grant.visibility == "shared")
    check(not grant.record_key or grant.record_key in schema.get("required", []))
    if grant.effect == "write":
        check(not spec.members and not spec.channels and grant.locked and not spec.text)
    parameters = {"type": "object", "properties": {}, "required": []}
    for key, rule in spec.bindings.items():
        prop = deepcopy(schema["properties"][key])
        required = key in schema.get("required", [])
        if rule.source == "user":
            prop.pop("description", None)
            prop.pop("title", None)
            if rule.choices is not None:
                check(prop["type"] == "string" and set(rule.choices) <= set(prop.get("enum", rule.choices)))
                prop["enum"] = rule.choices
            if rule.max_length is not None:
                check(prop["type"] == "string" and rule.max_length <= prop.get("maxLength", 500))
                prop["maxLength"] = rule.max_length
            parameters["properties"][key] = prop
            if required:
                parameters["required"].append(key)
        else:
            check(rule.choices is None and rule.max_length is None)
            if rule.source == "locked":
                check("value" in rule.model_fields_set)
                validate(schema, {key: rule.value}, partial=True)
            elif rule.source == "omit":
                check(not required)
            else:
                check(prop["type"] == "string")
        check(rule.source == "locked" or rule.value is None)
    for key, value in grant.locked.items():
        rule = spec.bindings.get(key)
        check(rule and rule.source == "locked" and remote_scope.digest(value) == remote_scope.digest(rule.value),
              "This destination must match the upstream restriction.")
    validate(parameters, {}, partial=True)
    return dict(source=spec.source, upstream=source, spec=spec.model_dump(exclude_unset=True) | {
        "members": spec.members, "channels": spec.channels, "limit": spec.limit, "text": spec.text},
        review=uuid4().hex, generation=item.generation, parameters=parameters,
        description=spec.description, fields=spec.fields, effect=grant.effect, permission=fingerprint(grant),
        **({"request": source["request"]} if item.kind == "api" else {}))


def authorize(item, definition, review):
    source = item.inventory.get(definition.get("source"))
    if (item.suspended or not source or source != definition.get("upstream")
            or definition.get("generation") != item.generation):
        raise ServiceError(409, "The connection changed. Review the tool again.")
    grant = remote_scope.require(remote_scope.grant_for(review, definition["source"], source))
    if (definition.get("permission") != fingerprint(grant) or definition.get("effect") != grant.effect
            or not set(definition["fields"]) <= grant.fields.keys()):
        raise ServiceError(403, "The upstream scope changed. Review the tool again.")
    return grant


def resolve(definition, args, org, user, grant):
    args = validate(definition["parameters"], args)
    values = {}
    for key, binding in definition["spec"]["bindings"].items():
        mode = binding["source"]
        if mode == "user":
            if key in args:
                values[key] = args[key]
        elif mode == "locked":
            values[key] = binding["value"]
        elif mode == "actor":
            if not user:
                raise ServiceError(403, "A verified identity is required.")
            values[key] = user
        elif mode == "organization":
            values[key] = org
        elif mode != "omit":
            raise ServiceError(409, "Review this mapping again.")
    values = validate(definition["upstream"]["parameters"], values)
    check(len(json.dumps(values).encode()) <= 8000)
    for key, value in grant.locked.items():
        check(key in values and remote_scope.digest(values[key]) == remote_scope.digest(value))
    if grant.visibility == "private":
        record = values.get(grant.record_key)
        if not user or not any(type(v) is type(record) and v == record for v in grant.records.get(user, [])):
            raise ServiceError(403, "Access to this record could not be verified.")
    if request := definition.get("request"):
        for key in api_request.template(request["url"])[1]:
            check(re.fullmatch(r"[a-zA-Z0-9_~-]+", str(values[key])), "Use one safe path segment.")
        api_request.build(request, values)
    return values


def output(definition, grant, raw):
    rows = raw.get("rows") if isinstance(raw, dict) and "rows" in raw else [raw]
    if not isinstance(rows, list) or len(rows) > 1000:
        raise ServiceError(502, "The service returned an invalid result.")
    filtered = []
    for row in rows[:definition["spec"]["limit"]]:
        selected = {}
        for key in definition["fields"]:
            value = row.get(key) if isinstance(row, dict) else None
            kind = grant.fields[key]
            if not ((kind == "string" and type(value) is str) or (kind == "boolean" and type(value) is bool)
                    or (kind == "integer" and type(value) is int and abs(value) < 2**53)
                    or (kind == "number" and type(value) in (float, int) and abs(value) < 2**53 and math.isfinite(value))):
                raise ServiceError(502, "A reviewed response field is missing or invalid.")
            selected[key] = value
        filtered.append(selected)
    if len(json.dumps(filtered).encode()) > 8000:
        raise ServiceError(502, "The selected result is too large.")
    return filtered
