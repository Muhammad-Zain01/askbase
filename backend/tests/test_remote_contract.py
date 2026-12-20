import pytest
from pydantic import ValidationError
from langchain_core.utils.function_calling import convert_to_openai_tool
from app.tools.remote import input_model


def test_nested_typed_schema_roundtrip():
    schema = {"type":"object","properties":{"filters":{"type":"array","maxItems":2,"items":{
        "type":"object","properties":{"size":{"type":"integer","minimum":1},
            "tag":{"type":["string","null"],"enum":["ok",None]}},"required":["size"]}}},"required":["filters"]}
    model = input_model(schema)
    data = {"filters":[{"size":1},{"size":2,"tag":None}]}
    assert model.model_validate(data).model_dump(exclude_unset=True) == data
    sent = convert_to_openai_tool(model)["function"]["parameters"]
    assert sent["properties"]["filters"]["items"]["properties"]["size"]["minimum"] == 1
    for bad in ({"size":False},{"size":"2"},{"size":0},{"size":1,"tag":"no"},{"size":1,"private":1}):
        with pytest.raises(ValidationError):
            model.model_validate({"filters":[bad]})
    with pytest.raises(ValidationError):
        model.model_validate({"filters":[{"size":1}]*3})


@pytest.mark.parametrize("bad", [{"additionalProperties":True},{"oneOf":[]},{"$ref":"external"},
    {"properties":{"name":{"type":"string","pattern":"."}}},{"properties":{"x":{"type":"string","default":"secret"}}},
    {"properties":{"x":{"type":"array","items":{}}}},{"properties":{"url":{"type":"string"}}}])
def test_closed_contract(bad):
    with pytest.raises(ValueError):
        input_model(dict(type="object",**bad))
