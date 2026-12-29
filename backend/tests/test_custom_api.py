"""Custom API operations: a fixed HTTPS template filled only from typed arguments, secret headers, and the outbound
rules for reads and writes. Nothing here needs a database or a network."""
import asyncio
import json
import logging
from urllib.parse import unquote
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
import pytest
from langchain_core.tools import ToolException, tool
from langchain_core.utils.function_calling import convert_to_openai_tool
from pydantic import ValidationError

from api_fixture import KEY, PATH, PUBLIC, TOKEN, FakeApi, api_input, saved
from app.core.errors import ServiceError
from app.services.website_crawler import public_addresses
from app.tools import api_request, remote
from app.tools.remote_schema import input_model


def call(**changes):
    """Send the saved operation once and return what the model would get."""
    args = changes.pop("args", {"number": 42, "title": "Gate code 1234", "priority": 2})
    changed = changes.pop("changed", lambda: None)
    definition, headers = saved(**changes)
    return asyncio.run(remote.api_call(definition, headers, args, lambda: None, changed))


class Reply(Exception):
    pass


# --- the template -------------------------------------------------------------------------------------------------

def test_a_template_keeps_its_placeholders_and_normalizes_the_rest():
    assert api_request.template("https://Orders.Example.org/orders/{number}/notes") == (
        "https://orders.example.org/orders/{number}/notes", ["number"])
    assert api_request.template("https://orders.example.org") == ("https://orders.example.org/", [])
    assert api_request.template("https://orders.example.org/{a}/x/{b}")[1] == ["a", "b"]


@pytest.mark.parametrize("url", [
    "https://{host}.example.org/x", "https://orders.example.org/a{b}", "https://orders.example.org/{a}{b}",
    "https://orders.example.org/{a}/{a}", "https://orders.example.org/{a/b}", "https://orders.example.org/{1a}",
    "https://orders.example.org/}{", "https://orders.example.org:8443/{a}", "https://user@orders.example.org/{a}",
])
def test_a_parameter_is_only_ever_a_whole_path_segment_on_a_fixed_host_and_port(url):
    with pytest.raises((ValueError, ServiceError)):
        api_request.template(url)


@pytest.mark.parametrize("value", ["../admin", "a/b", "x?y=1", "a#b", "%2e%2e", "..%2f..", "a b", "ä/ö", "\\x", "a;b", "%"])
def test_a_value_can_never_leave_its_segment(value):
    url = api_request.fill("https://orders.example.org/orders/{number}/notes", {"number": value})
    parts = httpx.URL(url)
    assert (parts.scheme, parts.host, parts.port, parts.query, parts.fragment) == ("https", "orders.example.org", None, b"", "")
    segments = parts.raw_path.decode().split("/")
    assert [segments[0], segments[1], segments[3]] == ["", "orders", "notes"] and len(segments) == 4
    assert unquote(segments[2]) == value


@pytest.mark.parametrize("value", ["", ".", ".."])
def test_a_value_that_is_a_dot_segment_or_empty_is_refused(value):
    with pytest.raises(ServiceError):
        api_request.fill("https://orders.example.org/orders/{number}/notes", {"number": value})


def test_the_request_is_built_from_the_saved_definition_only():
    definition, _ = saved(query=["priority"], body=["title"])
    url, query, body = api_request.build(definition["request"], {"number": 7, "title": "T", "priority": 0, "extra": "x"})
    assert (url, query, body) == ("https://orders.example.org/orders/7/notes", {"priority": 0}, {"title": "T"})
    assert api_request.build({**definition["request"], "body": []}, {"number": 7})[2] is None


# --- the definition -----------------------------------------------------------------------------------------------

@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "PATCH", "DELETE"])
def test_each_method_is_accepted(method):
    changes = {"method": method}
    if method in ("GET", "DELETE"):
        changes.update(body=[], parameters={"number": "integer"})
    if method == "GET":
        changes.update(sample={"number": 1})
    assert api_input(**changes).method == method


@pytest.mark.parametrize("changes", [
    {"method": "TRACE"}, {"method": "get"}, {"method": "CONNECT"},
    {"method": "GET", "sample": {"number": 1, "title": "x", "priority": 1}},   # a body on a GET
    {"method": "DELETE"},                                                       # a body on a DELETE
    {"parameters": {"number": "integer", "title": "string", "priority": "integer", "more": "string"}},   # not placed
    {"query": ["title"]},                                                       # placed twice
    {"query": ["missing"]}, {"body": ["number"]},
    {"sample": {"number": 1}},                                                  # a write takes no sample
    {"url": "http://orders.example.org/orders/{number}/notes"}, {"url": PATH + "?a=1"}, {"url": PATH + "#x"},
    {"extra": 1}, {"fields": []}, {"shared": False},
])
def test_a_definition_that_does_not_say_exactly_what_is_sent_is_refused(changes):
    with pytest.raises((ValidationError, ServiceError)):
        api_input(**changes)


@pytest.mark.parametrize("name", [
    "Host", "host", "Content-Length", "Transfer-Encoding", "Connection", "Cookie", "Set-Cookie",
    "Content-Type", "Accept-Encoding", "Upgrade", "TE", "Expect", "Proxy-Authorization", "X Bad", "X:Bad", "1X",
])
def test_a_secret_header_cannot_be_reserved_or_malformed(name):
    with pytest.raises(ValidationError):
        api_input(headers={name: "x"})


@pytest.mark.parametrize("value", ["", "two\nlines", "a b", "tab\t", "é", "x" * 2049])
def test_a_secret_header_value_is_one_visible_ascii_token(value):
    with pytest.raises(ValidationError):
        api_input(headers={"X-Api-Key": value})


def test_header_names_are_unique_whatever_their_case_and_limited_to_five():
    with pytest.raises(ValidationError):
        api_input(headers={"X-Key": "a", "x-key": "b"})
    with pytest.raises(ValidationError):
        api_input(headers={f"X-{i}": "a" for i in range(6)})
    assert len(api_input(headers={f"X-{i}": "a" for i in range(5)}).headers) == 5


def test_the_saved_definition_names_the_headers_and_never_holds_a_value():
    definition, _ = saved(headers={"X-Api-Key": KEY, "x-team": "t-" + KEY})
    assert definition["request"] == {
        "method": "POST", "url": PATH, "query": [], "body": ["title", "priority"], "headers": ["X-Api-Key", "x-team"],
    }
    assert KEY not in json.dumps(definition) and TOKEN not in json.dumps(definition)
    assert remote.view(SimpleNamespace(
        id="i", revision="r", name="Orders", url=PATH, kind="api", enabled=[], changed=[],
        instructions={}, definitions={"request": definition}
    )).headers == ["X-Api-Key", "x-team"]


def test_a_write_is_named_for_what_it_is_and_a_read_stays_a_lookup():
    assert list(remote.api_definition(api_input())) == ["request"]
    assert list(remote.api_definition(api_input(method="GET", body=[], sample={"number": 1, "title": "x", "priority": 1},
                                               query=["title", "priority"]))) == ["lookup"]


def test_the_parameters_are_the_strict_input_schema():
    definition, _ = saved()
    model = remote.input_model(definition["parameters"])
    ok = {"number": 42, "title": "Gate code", "priority": 2}
    assert model.model_validate(ok).model_dump() == ok
    for bad in ({**ok, "number": "42"}, {**ok, "number": 4.2}, {**ok, "priority": "high"},
                {**ok, "host": "evil.example.org"}, {**ok, "url": "https://evil.example.org"}, {"title": "x", "priority": 1}):
        with pytest.raises(ValidationError):
            model.model_validate(bad)
    assert definition["parameters"]["properties"]["title"] == {"type": "string"}


# --- one operation, as the model reaches it -------------------------------------------------------------------------

def operation(question="Add the note Gate code 1234 to order 42, priority 2", **changes):
    definition, headers = saved(**changes)
    item = SimpleNamespace(kind="api", id="c" * 32, name="Orders", url=PATH, definitions={"request": definition},
                           encrypted_token=None, encrypted_headers="h", enabled=["request"], changed=[])
    choice = SimpleNamespace(name="request", definition=None, revision="r", connector_id=item.id)
    service = MagicMock()
    service.connectors.check.return_value = item
    service.providers.decrypt.return_value = json.dumps(headers)
    turn = SimpleNamespace(events=None, org_id="o", user_id="u", write_sent=False, writes_unknown=0, person=None, delivery_id=None,
                           testing=None)
    service.turn = turn
    return remote.remote_operation(turn, service, item, choice, question), service


def test_the_model_sees_a_write_as_a_change_to_make_only_on_request():
    op, _ = operation()
    assert op.description.startswith("Changes data in Orders. Use it only when the user asks for this change.")
    assert op.budgets == ("remote",) and op.kind == "tool"
    assert KEY not in op.description and TOKEN not in op.description
    read, _ = operation(method="GET", body=[], query=["title", "priority"], sample={"number": 1, "title": "x", "priority": 1})
    assert not read.description.startswith("Changes data")


def test_only_arguments_the_user_wrote_can_reach_the_service_and_none_can_move_the_path():
    op, _ = operation()
    good = op.schema.model_validate({"number": 42, "title": "Gate code 1234", "priority": 2})
    assert op.identity(good)
    for title in ("Something the user never said", "Gate code 1234 and more"):
        with pytest.raises(ToolException):
            op.identity(op.schema.model_validate({"number": 42, "title": title, "priority": 2}))
    dots, _ = operation("Add a note now to order ..", url="https://orders.example.org/orders/{code}/notes",
                        parameters={"code": "string", "title": "string"}, body=["title"])
    assert dots.identity(dots.schema.model_validate({"code": "order", "title": "now"}))
    with pytest.raises(ToolException):
        dots.identity(dots.schema.model_validate({"code": "..", "title": "now"}))
    with pytest.raises(ValidationError):
        dots.schema.model_validate({"code": "", "title": "now"})
    for bad in ({"number": "42", "title": "x", "priority": 2}, {"number": 42, "title": "x", "priority": 2, "path": "/admin"}):
        with pytest.raises(ValidationError):
            op.schema.model_validate(bad)


# --- what is sent -------------------------------------------------------------------------------------------------

def test_a_post_matches_its_template_exactly():
    api = FakeApi(httpx.Response(201, json={"status": "Added", "private": "excluded"}))
    with api.serving():
        assert call() == {"status": "Added"}
    (request,) = api.requests
    assert (request.method, api.where()) == ("POST", "https://orders.example.org/orders/42/notes")
    assert api.body() == {"title": "Gate code 1234", "priority": 2}
    assert request.headers["content-type"] == "application/json"
    assert request.headers["x-api-key"] == KEY and request.headers["authorization"] == "Bearer " + TOKEN
    assert request.headers["host"] == "orders.example.org"


def test_query_parameters_are_encoded_and_a_get_has_no_body():
    api = FakeApi()
    with api.serving():
        call(method="GET", body=[], query=["title", "priority"], sample={"number": 1, "title": "x", "priority": 1},
             args={"number": 42, "title": "a&b=c d", "priority": 0})
    (request,) = api.requests
    assert request.method == "GET" and request.content == b""
    assert api.where() == "https://orders.example.org/orders/42/notes?title=a%26b%3Dc+d&priority=0"


@pytest.mark.parametrize("method", ["PUT", "PATCH"])
def test_put_and_patch_send_their_json_body_and_delete_sends_none(method):
    api = FakeApi()
    with api.serving():
        call(method=method)
        call(method="DELETE", body=[], parameters={"number": "integer"}, args={"number": 42})
    assert api.methods == [method, "DELETE"] and api.body(0) == {"title": "Gate code 1234", "priority": 2}
    assert api.requests[1].content == b""


@pytest.mark.parametrize("reply, result", [
    (httpx.Response(204), {"status": 204}),
    (httpx.Response(200, text="OK"), {"status": 200}),
    (httpx.Response(201, json={"id": 9}), {"status": 201}),
    (httpx.Response(200, json=[1, 2]), {"status": 200}),
    (httpx.Response(202, json={"status": "x" * 600_000}), {"status": 202}),
    (httpx.Response(200, headers={"content-encoding": "br"}, stream=httpx.ByteStream(b"??")), {"status": 200}),
    (httpx.Response(200, json={"status": KEY}), {"status": 200}),
    (httpx.Response(200, json={"status": "token " + TOKEN}), {"status": 200}),
    (httpx.Response(201, json={"status": "Added"}), {"status": "Added"}),
])
def test_any_accepted_answer_to_a_write_is_a_success_and_never_shows_a_secret(reply, result):
    api, changed = FakeApi(reply), MagicMock()
    with api.serving():
        assert call(changed=changed) == result
    changed.assert_called_once()
    assert len(api.requests) == 1


@pytest.mark.parametrize("reply, unknown", [
    (httpx.ReadTimeout("slow"), True), (httpx.RemoteProtocolError("dropped"), True), (httpx.ReadError("reset"), True),
    (httpx.WriteTimeout("slow"), True), (httpx.Response(500), True), (httpx.Response(503), True),
    (httpx.Response(303, headers={"location": "/done"}), True),
    (httpx.ConnectError("refused"), False), (httpx.ConnectTimeout("slow"), False),
    (httpx.Response(400), False), (httpx.Response(403), False), (httpx.Response(404), False), (httpx.Response(429), False),
])
def test_a_failed_write_says_whether_the_change_may_have_been_made(reply, unknown):
    api, changed = FakeApi(reply), MagicMock()
    with api.serving(), pytest.raises(ServiceError):
        call(changed=changed)
    assert len(api.requests) == 1 and changed.called is unknown


def test_a_write_refused_before_it_is_sent_changed_nothing_and_a_read_never_does():
    changed = MagicMock()
    with FakeApi().serving(addresses=[ServiceError(422, "Only public websites can be added.")]), pytest.raises(ServiceError):
        call(changed=changed)
    definition, headers = saved()

    def revoked():
        raise ServiceError(409, "This tool is off.")

    with FakeApi().serving() as api, pytest.raises(ServiceError):
        asyncio.run(remote.api_call(definition, headers, {"number": 1, "title": "t", "priority": 1}, revoked, changed))
    assert api.requests == []
    with FakeApi().serving():
        call(method="GET", body=[], query=["title", "priority"], sample={"number": 1, "title": "x", "priority": 1}, changed=changed)
    changed.assert_not_called()


def test_a_write_never_follows_a_redirect_and_is_sent_once():
    for status in (301, 302, 307, 308):
        api = FakeApi(httpx.Response(status, headers={"location": "https://orders.example.org/elsewhere"}))
        with api.serving(), pytest.raises(ServiceError):
            call()
        assert len(api.requests) == 1


def test_a_get_follows_a_redirect_within_its_own_host_and_checks_the_address_again():
    changes = {"method": "GET", "body": [], "query": ["title"], "parameters": {"number": "integer", "title": "string"},
               "sample": {"number": 1, "title": "x"}}
    api = FakeApi()
    api.replies = [httpx.Response(301, headers={"location": "/moved/notes"}), httpx.Response(200, json={"status": "Open"})]
    lookups = MagicMock(return_value=["93.184.216.34"])
    with api.serving(addresses=lookups):
        assert call(args={"number": 42, "title": "t"}, **changes) == {"status": "Open"}
    assert [api.where(0), api.where(1)] == ["https://orders.example.org/orders/42/notes?title=t", "https://orders.example.org/moved/notes"]
    assert lookups.call_count == 2 and all(r.headers["x-api-key"] == KEY for r in api.requests)


@pytest.mark.parametrize("location", [
    "https://evil.example.org/", "http://orders.example.org/notes", "https://127.0.0.1/", "https://169.254.169.254/latest/meta-data/",
    "https://user@orders.example.org/", "https://orders.example.org:8443/", "//evil.example.org/x", "https://[::1]/",
    "https://orders.example.org:abc/", "https://[",
])
def test_a_get_never_follows_a_redirect_to_another_host_scheme_or_port(location):
    api = FakeApi(httpx.Response(302, headers={"location": location}))
    with api.serving(), pytest.raises(ServiceError):
        call(method="GET", body=[], query=["title"], parameters={"number": "integer", "title": "string"},
             sample={"number": 1, "title": "x"}, args={"number": 42, "title": "t"})
    assert len(api.requests) == 1


def test_a_redirect_to_a_host_that_now_resolves_privately_is_refused_before_it_is_sent():
    api = FakeApi(httpx.Response(302, headers={"location": "/next"}))
    answers = iter([["93.184.216.34"], ServiceError(422, "Only public websites can be added.")])

    def lookup(host, port):
        answer = next(answers)
        if isinstance(answer, Exception):
            raise answer
        return answer

    with api.serving(addresses=lookup), pytest.raises(ServiceError):
        call(method="GET", body=[], query=["title"], parameters={"number": "integer", "title": "string"},
             sample={"number": 1, "title": "x"}, args={"number": 42, "title": "t"})
    assert len(api.requests) == 1


def test_a_get_follows_at_most_three_redirects():
    api = FakeApi(httpx.Response(302, headers={"location": "/again"}))
    with api.serving(), pytest.raises(ServiceError):
        call(method="GET", body=[], query=["title"], parameters={"number": "integer", "title": "string"},
             sample={"number": 1, "title": "x"}, args={"number": 42, "title": "t"})
    assert len(api.requests) == 4


@pytest.mark.parametrize("host", ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "[::1]", "0.0.0.0", "100.64.0.1"])
def test_a_url_that_resolves_to_a_private_or_metadata_address_is_refused_before_any_request(host):
    api = FakeApi()
    with patch("app.tools.outbound.public_addresses", public_addresses), patch(
        "app.tools.outbound.httpx.AsyncHTTPTransport", side_effect=lambda **_: httpx.MockTransport(api)
    ), pytest.raises(ServiceError):
        call(url=f"https://{host}/orders/{{number}}/notes")
    assert api.requests == []


def test_only_a_listed_service_on_this_computer_is_reached_over_http_or_a_custom_port(monkeypatch):
    local = "http://localhost:3001/rest/companies"
    with pytest.raises((ServiceError, ValueError)):
        api_request.template(local)
    # Naming another private address does not open it.
    monkeypatch.setenv("ASKBASE_LOCAL_SERVICES", "http://localhost:3001, http://10.0.0.5:3001")
    assert api_request.template(local)[0] == local
    for other in ("http://localhost:3002/x", "http://10.0.0.5:3001/x", "http://127.0.0.1:3001/x"):
        with pytest.raises((ServiceError, ValueError)):
            api_request.template(other)
    api = FakeApi()
    with patch("app.tools.outbound.public_addresses", side_effect=AssertionError), patch(
        "app.tools.outbound.httpx.AsyncHTTPTransport", side_effect=lambda **_: httpx.MockTransport(api)
    ):
        call(url="http://localhost:3001/orders/{number}/notes")
    assert str(api.requests[0].url).startswith("http://127.0.0.1:3001/orders/")
    assert api.requests[0].headers["host"] == "localhost:3001"


def test_a_dotted_body_parameter_is_sent_nested():
    names = ["name.firstName", "name.lastName", "emails.primaryEmail"]
    definition = remote.api_definition(api_input(
        url="https://api.example.org/people", body=names, query=[], parameters=dict.fromkeys(names, "string")))["request"]
    args = input_model(definition["parameters"]).model_validate(
        {"name.firstName": "Ada", "name.lastName": "Lovelace", "emails.primaryEmail": "ada@example.org"}
    ).model_dump(exclude_none=True)
    assert api_request.build(definition["request"], args)[2] == {
        "name": {"firstName": "Ada", "lastName": "Lovelace"}, "emails": {"primaryEmail": "ada@example.org"}}


@pytest.mark.parametrize("changes", [
    dict(body=["name", "name.firstName"], query=[], parameters={"name": "string", "name.firstName": "string"}),
    dict(body=[], query=["name.firstName"], parameters={"name.firstName": "string"}),
    dict(body=["name..first"], query=[], parameters={"name..first": "string"}),
])
def test_a_dotted_name_that_has_no_one_place_in_the_body_is_refused(changes):
    with pytest.raises(ValidationError):
        api_input(url="https://api.example.org/people", **changes)


def test_a_star_shares_the_whole_reply_but_never_a_secret_or_an_oversized_one():
    read = dict(method="GET", body=[], query=["title", "priority"], fields=["*"],
                sample={"number": 1, "title": "x", "priority": 1})
    reply = {"data": {"people": [{"name": {"firstName": "Ada"}}]}}
    with FakeApi(httpx.Response(200, json=reply)).serving():
        assert call(**read) == reply
    for refused in ({"data": {"echo": TOKEN}}, {"data": "x" * 9000}):
        with FakeApi(httpx.Response(200, json=refused)).serving(), pytest.raises(ServiceError):
            call(**read)
    with pytest.raises(ValidationError):
        api_input(fields=["*", "status"])


def test_a_manual_test_shows_the_whole_reply_and_what_the_assistant_gets():
    definition, headers = saved()
    args = {"number": 42, "title": "t", "priority": 1}
    for reply, shared, problem in (
        (httpx.Response(201, json={"status": "ok", "other": 1}), {"status": "ok"}, None),
        (httpx.Response(400, json={"error": "email taken"}), None, "refused"),
    ):
        api = FakeApi(reply)
        with api.serving():
            result = asyncio.run(remote.probe(definition, headers, args, lambda: None))
        assert result["reply"] == reply.json() and result["shared"] == shared and len(api.requests) == 1
        assert (result["problem"] is None) if problem is None else problem in result["problem"]
        assert result["sent"]["body"] == {"title": "t", "priority": 1}
        assert TOKEN not in json.dumps(result) and KEY not in json.dumps(result)
    with FakeApi(httpx.Response(200, json={"echo": TOKEN})).serving():
        result = asyncio.run(remote.probe(definition, headers, args, lambda: None))
    assert result["reply"] is None and TOKEN not in json.dumps(result)


def test_an_optional_parameter_is_sent_only_when_it_has_a_value():
    op, _ = operation("Add the note Gate to order 42", optional=["priority"])
    assert op.schema.model_json_schema()["required"] == ["number", "title"]
    for extra in ({}, {"priority": None}):
        args = op.schema.model_validate({"number": 42, "title": "Gate", **extra})
        assert op.identity(args) and remote.given(args) == {"number": 42, "title": "Gate"}
    with pytest.raises(ToolException):
        op.identity(op.schema.model_validate({"number": 42, "title": "Gate", "priority": 9}))
    with pytest.raises(ValidationError):
        op.schema.model_validate({"number": 42})
    with pytest.raises(ValidationError):
        api_input(optional=["number"])


def test_the_model_is_shown_every_dotted_parameter_and_its_call_is_sent_nested():
    names = ["name.firstName", "emails.primaryEmail"]
    op, _ = operation("Create Ada with ada@example.org", url="https://api.example.org/people", body=names, query=[],
                      parameters=dict.fromkeys(names, "string"))

    @tool(op.name, args_schema=op.schema, description="d")
    def bound(**kwargs):
        return ""

    shown = convert_to_openai_tool(bound)["function"]["parameters"]
    assert set(shown["properties"]) == set(shown["required"]) == {"name_firstName", "emails_primaryEmail"}
    args = op.schema.model_validate({"name_firstName": "Ada", "emails_primaryEmail": "ada@example.org"})
    assert op.identity(args)
    api = FakeApi(httpx.Response(201, json={"status": "ok"}))
    with api.serving():
        asyncio.run(op.execute(args))
    assert json.loads(api.requests[0].content) == {"name": {"firstName": "Ada"}, "emails": {"primaryEmail": "ada@example.org"}}


def test_a_read_over_the_size_cap_is_refused():
    api = FakeApi(httpx.Response(200, json={"status": "x" * 600_000}))
    with api.serving(), pytest.raises(ServiceError):
        call(method="GET", body=[], query=["title", "priority"], sample={"number": 1, "title": "x", "priority": 1})
    assert len(api.requests) == 1


# --- secrets stay secret --------------------------------------------------------------------------------------------

def test_no_secret_reaches_a_log_record_or_an_error_whatever_the_outcome(caplog):
    caplog.set_level(logging.DEBUG)
    outcomes = [httpx.Response(201, json={"status": "Added"}), httpx.Response(500, json={"status": "no"}), httpx.ConnectError("x")]
    for reply in outcomes:
        api = FakeApi(reply)
        with api.serving():
            try:
                call()
            except ServiceError as error:
                assert KEY not in str(error) and TOKEN not in str(error)
    assert KEY not in caplog.text and TOKEN not in caplog.text
    assert "Gate code 1234" not in caplog.text and "orders/42" not in caplog.text


def test_a_read_that_returns_a_credential_is_refused():
    for body in ({"status": KEY}, {"status": "token " + TOKEN}):
        with FakeApi(httpx.Response(200, json=body)).serving(), pytest.raises(ServiceError) as raised:
            call(method="GET", body=[], query=["title", "priority"], sample={"number": 1, "title": "x", "priority": 1})
        assert "credential" in raised.value.detail and KEY not in raised.value.detail


def test_a_secret_header_value_cannot_be_hidden_in_another_field():
    secrets = [KEY]
    for value in ({"name": "x " + KEY}, {"fields": ["a", {"k": KEY}]}):
        with pytest.raises(ServiceError):
            remote.protect_secrets(value, secrets)
    remote.protect_secrets({"name": "fine"}, [None, ""])


def test_a_dropped_connection_is_not_retried():
    api = FakeApi(httpx.ConnectError("reset"))
    with api.serving(), pytest.raises(ServiceError):
        call()
    assert len(api.requests) == 1


# --- whole values ---------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("value, question", [
    (4512, "Please cancel order 4512"), (4512, "Cancel order #4512."), (4512, "cancel (4512), please"),
    (4512, "order:4512"), (4512, "订单4512的状态"), (4512, "4512번 주문"), (-5, "set it to -5"), (45.5, "pay 45.5 now"),
    (45.0, "pay 45 now"), (45.0, "pay 45.0 now"), ("Ann", "Where is Ann's order?"), ("A-17", "status of A-17?"),
    ("straße", "STRASSE bitte"), ("नमक", "नमक भेजें"), ("a@b.org", "mail a@b.org today"),
])
def test_a_value_the_user_wrote_as_a_whole_is_stated(value, question):
    assert remote.stated(value, question)


@pytest.mark.parametrize("value, question", [
    (45, "Please cancel order 4512"), (1, "Please cancel order 4512"), (12, "Please cancel order 4512"),
    (45, "pay 45.50"), (50, "pay 45.50"), (1, "pay 1,000"), (5, "set it to -5"), (4512, "order AB4512"),
    (4512, "order 4512a"), (4512, "order 4512-7"), (17, "status of A-17"), ("cat", "concatenate"),
    ("b.org", "mail a@b.org"), ("नम", "नमक भेजें"), ("", "anything"),
])
def test_part_of_what_the_user_wrote_is_not_stated(value, question):
    assert not remote.stated(value, question)


def test_a_write_cannot_take_a_boolean_the_model_would_choose_alone():
    for method in ("POST", "PUT", "PATCH", "DELETE"):
        with pytest.raises(ValidationError):
            api_input(method=method, parameters={"number": "integer", "force": "boolean"}, body=[], query=["force"])
    assert api_input(method="GET", parameters={"number": "integer", "full": "boolean"}, body=[], query=["full"],
                     sample={"number": 1, "full": True})


def test_the_digits_inside_another_number_cannot_reach_a_delete():
    op, _ = operation("Please cancel order 4512", method="DELETE", body=[], parameters={"number": "integer"})
    assert op.identity(op.schema.model_validate({"number": 4512}))
    for number in (45, 1, 512):
        with pytest.raises(ToolException):
            op.identity(op.schema.model_validate({"number": number}))


# --- one way to authenticate ----------------------------------------------------------------------------------------

def test_a_custom_api_authenticates_with_secret_headers_only():
    with pytest.raises(ValidationError):
        api_input(token="abc")
    for value in ("Bearer abc.def", "Basic dXNlcjpwYXNz", "rawkey"):
        assert api_input(headers={"Authorization": value}).headers["Authorization"].get_secret_value() == value
    for bad in ("Bearer  two", "a b c", " lead", "trail ", "Bearer a\r\nX: 1", "Bearer\tabc"):
        with pytest.raises(ValidationError):
            api_input(headers={"Authorization": bad})


def test_the_credential_after_its_scheme_is_protected_too():
    api = FakeApi(httpx.Response(200, json={"status": TOKEN}))
    with api.serving():
        assert call() == {"status": 200}


# --- what a turn says after a write ---------------------------------------------------------------------------------

def test_a_redirect_that_carries_a_query_is_followed():
    api = FakeApi()
    api.replies = [httpx.Response(302, headers={"location": "/v2/item?id=7"}), httpx.Response(200, json={"status": "Open"})]
    with api.serving():
        assert call(method="GET", body=[], query=["title", "priority"], sample={"number": 1, "title": "x", "priority": 1}) == {"status": "Open"}
    assert api.where() == "https://orders.example.org/v2/item?id=7"


def test_rotation_during_address_resolution_stops_a_prepared_write_before_send():
    op, service = operation()
    api = FakeApi()
    args = op.schema.model_validate({"number": 42, "title": "Gate code 1234", "priority": 2})

    def rotate(*_):
        original = service.connectors.check.return_value
        service.connectors.check.return_value = SimpleNamespace(**{**vars(original), "encrypted_headers": "new"})
        return [PUBLIC]

    with api.serving(addresses=rotate), pytest.raises(ServiceError, match="credentials changed"):
        asyncio.run(op.execute(args))
    assert not api.requests and not service.turn.write_sent


def test_a_write_that_was_sent_marks_the_turn_and_a_later_check_cannot_fail_it():
    op, service = operation()
    turn = service.turn
    args = op.schema.model_validate({"number": 42, "title": "Gate code 1234", "priority": 2})
    service.check_caller.side_effect = [None, None, ServiceError(404, "Organization not found.")]
    with FakeApi(httpx.Response(201, json={"status": "Added"})).serving():
        (hit,) = asyncio.run(op.execute(args))
    assert hit.text == '{"status": "Added"}' and turn.write_sent


@pytest.mark.parametrize("outcome", [ServiceError(502, "The model returned an invalid answer."), RuntimeError("x"), "no_answer", "conversation", "answered"])
def test_a_turn_that_fails_after_a_write_says_the_change_may_have_been_made(outcome):
    from app.schemas.rag import ChatResponse
    from app.services import agent_service

    async def answer(self, request, turn, trace):
        turn.write_sent, turn.writes_unknown = True, 1
        if isinstance(outcome, Exception):
            raise outcome
        return ChatResponse(answer="No.", status=outcome), None

    with patch.object(agent_service.AgentService, "answer_turn", answer):
        response, _ = asyncio.run(agent_service.AgentService.run(agent_service.AgentService.__new__(agent_service.AgentService), None, SimpleNamespace(delivery_id=None, evaluation=False)))
    assert (response.answer, response.status, response.citations) == (agent_service.CHANGE_UNCONFIRMED, "conversation", [])


def test_a_reply_about_an_accepted_write_is_shown_as_the_model_wrote_it():
    from app.schemas.rag import ChatResponse
    from app.services import agent_service

    async def answer(self, request, turn, trace):
        return ChatResponse(answer="Saved.", status="conversation"), None

    with patch.object(agent_service.AgentService, "answer_turn", answer):
        service = agent_service.AgentService.__new__(agent_service.AgentService)
        response, _ = asyncio.run(service.run(None, SimpleNamespace(delivery_id=None, evaluation=False, write_sent=True, writes_unknown=0)))
    assert response.answer == "Saved."


def test_the_same_request_is_one_call_whether_an_optional_value_is_empty_or_left_out():
    op, _ = operation(optional=["title"])
    left_out, empty = ({"number": 42, "priority": 2}, {"number": 42, "priority": 2, "title": ""})
    assert op.identity(op.schema.model_validate(left_out)) == op.identity(op.schema.model_validate(empty))
    filled = {**left_out, "title": "Gate code 1234"}
    assert op.identity(op.schema.model_validate(filled)) != op.identity(op.schema.model_validate(left_out))


def test_no_write_follows_one_whose_outcome_is_unknown():
    op, service = operation()
    args = op.schema.model_validate({"number": 42, "title": "Gate code 1234", "priority": 2})
    with FakeApi(httpx.Response(500)).serving(), pytest.raises(ServiceError):
        asyncio.run(op.execute(args))
    assert service.turn.writes_unknown == 1
    with pytest.raises(ServiceError, match="may have been made"):
        op.identity(args)


def test_a_refused_write_reports_only_the_status():
    op, service = operation()
    args = op.schema.model_validate({"number": 42, "title": "Gate code 1234", "priority": 2})
    with FakeApi(httpx.Response(400, json={"error": "private detail"})).serving(), pytest.raises(ServiceError) as raised:
        asyncio.run(op.execute(args))
    assert "HTTP 400" in raised.value.detail and "private detail" not in raised.value.detail
    assert not service.turn.write_sent


def test_a_turn_that_sent_nothing_fails_and_refuses_as_before():
    from app.schemas.rag import ChatResponse
    from app.services import agent_service

    service = agent_service.AgentService.__new__(agent_service.AgentService)

    async def refused(self, request, turn, trace):
        return ChatResponse(answer="No.", status="no_answer"), None

    async def failed(self, request, turn, trace):
        raise ServiceError(409, "This tool is off.")

    with patch.object(agent_service.AgentService, "answer_turn", refused):
        assert asyncio.run(service.run(None, SimpleNamespace(delivery_id=None, evaluation=False, write_sent=False)))[0].status == "no_answer"
    with patch.object(agent_service.AgentService, "answer_turn", failed), pytest.raises(ServiceError):
        asyncio.run(service.run(None, SimpleNamespace(delivery_id=None, evaluation=False, write_sent=False)))


# --- replacing a credential -----------------------------------------------------------------------------------------

def replace(item, **body):
    from app.schemas.connectors import CredentialsInput
    from app.services.tool_service import ToolService

    service = MagicMock()
    service.connectors.get.return_value = item
    service.providers.encrypt.side_effect = lambda value: "enc:" + value
    ToolService.replace_credentials(service, "o", "u", item.id, CredentialsInput.model_validate(body))
    return service


def connection():
    definition, _ = saved()
    return SimpleNamespace(id="c", kind="api", name="Orders", url=PATH, instructions={},
                           definitions={"request": definition})


def test_credentials_are_replaced_and_nothing_else_changes():
    service = replace(connection(), headers={"X-Api-Key": "new", "Authorization": "Bearer next"})
    service.connectors.replace_credentials.assert_called_once_with(
        "o", "c", 'enc:{"X-Api-Key": "new", "Authorization": "Bearer next"}')
    service.admin_check.assert_called_with("o", "u")
    assert not service.connectors.toggle.called


@pytest.mark.parametrize("body", [
    {"headers": {"X-Api-Key": "new"}}, {"headers": {"X-Api-Key": "a", "Authorization": "b", "X-More": "c"}}, {},
])
def test_a_replacement_names_the_same_secrets_as_the_connection(body):
    with pytest.raises(ServiceError) as raised:
        replace(connection(), **body)
    assert raised.value.status_code == 422


@pytest.mark.parametrize("body", [
    {"headers": {"Host": "a"}}, {"headers": {"X-Api-Key": "a b"}}, {"token": "a b"}, {"token": ""}, {"url": "https://x.org"},
])
def test_a_replacement_is_validated_like_a_new_connection(body):
    from app.schemas.connectors import CredentialsInput

    with pytest.raises(ValidationError):
        CredentialsInput.model_validate(body)


def test_redirects_share_the_response_size_limit():
    api = FakeApi()
    api.replies = [httpx.Response(302, headers={"location": "/next"}, content=b"a" * 300_000),
                   httpx.Response(200, json={"status": "b" * 300_000})]
    with api.serving(), pytest.raises(ServiceError):
        call(method="GET", body=[], query=["title", "priority"], sample={"number": 1, "title": "x", "priority": 1})
    assert api.methods == ["GET", "GET"]
