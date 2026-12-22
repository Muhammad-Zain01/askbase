"""Closed, bounded JSON Schema subset shared by discovery, the agent and request reconstruction."""
import math
import re
from typing import Annotated, Literal

from langchain_core.utils.function_calling import convert_to_openai_tool
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, create_model

TYPES = {"string": str, "integer": int, "number": float, "boolean": bool}
UNSAFE = {"url", "uri", "endpoint", "host", "headers", "command", "script", "sql", "code_to_run",
          "method", "operation", "function", "callback", "webhook", "redirect", "authorization", "constructor",
          "prototype", "model_config"}
CONFIG = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


def require(ok):
    if not ok:
        raise ValueError("Unsupported remote schema.")


def length(prop, suffix, cap):
    lo, hi = prop.get("min" + suffix, 0), prop.get("max" + suffix, cap)
    require(type(lo) is type(hi) is int and 0 <= lo <= hi and lo <= cap)
    return Field(min_length=lo, max_length=min(hi, cap))


def input_model(schema: dict, *, nullable_defaults=False) -> type[BaseModel]:
    count = 0

    def parse(prop, level):
        nonlocal count
        count += 1
        require(count <= 48 and level <= 5 and isinstance(prop, dict))
        kind = prop.get("type")
        nullable = isinstance(kind, list)
        if nullable:
            require(len(kind) == 2 and "null" in kind and level)
            kind = next((k for k in kind if k != "null"), None)
        require(isinstance(kind, str) and (level or kind == "object"))
        require(all(isinstance(prop.get(k, ""), str) for k in ("description", "title")))
        rules = prop.keys() - {"type", "title", "description"}
        if kind == "object":
            require(rules <= {"properties", "required", "additionalProperties"})
            require(prop.get("additionalProperties", False) is False)
            properties = prop.get("properties", {})
            required = prop.get("required", [])
            require(isinstance(properties, dict) and len(properties) <= 12 and isinstance(required, list))
            require(all(isinstance(k, str) and k in properties for k in required) and len(set(required)) == len(required))
            fields = {}
            for key, child in properties.items():
                require(isinstance(key, str) and re.fullmatch(r"(?=.{1,40}$)[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)*", key)
                        and not key.startswith("model_") and not hasattr(BaseModel, key)
                        and (nullable_defaults or key.lower() not in UNSAFE))
                field = parse(child, level + 1)
                if key not in required:
                    field = field | None
                fields[key] = (field, Field(... if key in required else None))
            base = create_model("RemoteInput" + str(count), __config__=CONFIG, **fields)
        elif kind == "array":
            require(rules <= {"items", "minItems", "maxItems"})
            base = Annotated[list[parse(prop.get("items"), level + 1)], length(prop, "Items", 20)]
        else:
            require(kind in TYPES)
            rules -= {"enum"}
            base = TYPES[kind]
            if kind == "string":
                require(rules <= {"minLength", "maxLength"})
                base = Annotated[str, length(prop, "Length", 500)]
            elif kind in ("integer", "number"):
                names = {"minimum": "ge", "maximum": "le", "exclusiveMinimum": "gt", "exclusiveMaximum": "lt"}
                require(rules <= names.keys())
                limits = {names[k]: prop[k] for k in rules}
                require(all(type(v) in (float, int) and abs(v) < 2**53 and math.isfinite(v) for v in limits.values()))
                require(max(limits.get("ge", -2**53), limits.get("gt", -2**53)) <=
                        min(limits.get("le", 2**53), limits.get("lt", 2**53)))
                limits.setdefault("gt", -2**53)
                limits.setdefault("lt", 2**53)
                base = Annotated[base, Field(**limits)]
            else:
                require(not rules)
            if "enum" in prop:
                values = prop["enum"]
                require(isinstance(values, list) and 1 <= len(values) <= 32)
                validator = TypeAdapter(base, config=CONFIG)
                for value in values:
                    if value is not None or not nullable:
                        validator.validate_python(value)
                require(len(set(values)) == len(values))
                nullable = False
                base = Literal[tuple(values)]
        return base | None if nullable else base

    result = parse(schema, 0)
    # All supported providers use this conversion. Reject truncated nested declarations.
    converted = convert_to_openai_tool(result)["function"]["parameters"]

    def verify(node, declared):
        if "anyOf" in declared:
            declared = declared["anyOf"][0]
        if "properties" in node:
            require(set(declared.get("properties", {})) == set(node["properties"]))
            require(set(declared.get("required", [])) == set(node.get("required", [])))
            for key, child in node["properties"].items():
                verify(child, declared["properties"][key])
        if "items" in node:
            verify(node["items"], declared["items"])

    verify(schema, converted)
    return result
