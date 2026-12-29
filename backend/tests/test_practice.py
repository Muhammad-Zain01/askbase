"""The tools of an evaluation. A call on Practice never leaves the server, whichever of the two locks is asked."""
import asyncio
import json
from unittest.mock import patch

import httpx
import pytest

from app.core.errors import ServiceError
from app.core.target import Target
from app.repositories.provider_repository import ProviderRepository
from app.schemas.evaluation import RunTool
from app.tools import remote
from app.tools.apps import twenty
from app.tools.apps.errors import Notice, is_down
from app.tools.policy import RemoteChoice
from app.tools.practice import ToolTest
from app.tools.runtime import Turn
from app.tools.web import WebSearch, web_operation
from api_fixture import KEY as API_KEY
from support import call, chat_result, final
from test_twenty import TwentyCase
from twenty_fixture import KEY, URL

# Values for every Twenty tool, each written in the message so the normal checks accept them.
VALUES = {
    "firstName": "Sara", "lastName": "Khan", "email": "sara@example.com", "phone": "+47 22 22 22 22", "jobTitle": "Engineer",
    "name": "Acme", "domain": "acme.example", "amount": 40, "currency": "USD", "stage": "PROPOSAL", "closeDate": "2030-03-04",
    "title": "Call", "details": "Bring notes", "dueDate": "2030-03-04", "text": "Went well", "status": "DONE", "record": "Ann Example",
}
MESSAGE = ". ".join(str(value) for value in VALUES.values())
CHANGES = {name: definition for name, definition in twenty.definitions(URL).items() if definition["request"]["method"] != "GET"}
API = {"kind": "api", "shared": True, "description": "Change an order.", "fields": ["status"],
       "parameters": {"number": "integer", "note": "string"}, "headers": {"X-Api-Key": API_KEY}}


def arguments(definition):
    return {name: VALUES[name] for name in definition["parameters"]["properties"]}


class PracticeCase(TwentyCase):
    """Calls one operation as an evaluation turn does. Every request that would leave reaches `self.crm` or `self.sent`."""

    def setUp(self):
        super().setUp()
        self.tools = self.services.evaluations.tools
        self.run_id = self.saved_run()

    def saved_run(self):
        with self.database() as db:
            db.execute("insert into evaluation_runs (id,org_id,target,status,config,questions,created_at) "
                       "values ('run',%s,'draft','running','{}','[]','t')", (self.org_id,))
        return "run"

    def respond(self, request):
        self.sent.append(request)
        return self.crm(request) if request.headers["host"] == "crm.example.org" else httpx.Response(200, json={"status": "Added"})

    def add_api(self, method, **changes):
        response = self.client.post(self.tools_url + "/connectors", json={
            **API, "name": f"Orders {method}", "method": method, "url": "https://orders.example.org/orders/{number}",
            **({"query": ["note"]} if method in ("GET", "DELETE") else {"body": ["note"]}),
            **({"sample": {"number": 1, "note": "x"}} if method == "GET" else {}), **changes})
        assert response.status_code == 201, response.text
        item = response.json()["connector"]
        assert self.client.patch(f"{self.tools_url}/connectors/{item['id']}", json={
            "name": item["tools"][0]["name"], "revision": item["revision"], "enabled": True}).status_code == 204
        return item["id"], item["tools"][0]["name"]

    def turn(self, question_id="question", target=None):
        target = target or Target.draft()
        started = [RunTool(**{name: item[name] for name in RunTool.model_fields})
                   for item in self.client.get(self.base + "/evaluations/tools").json() if item["mode"]]
        return Turn(self.org_id, target, self.services.versions.pipeline(self.org_id, Target.draft()), None,
                    self.services.agent.retrieval, testing=self.tools.test(self.org_id, self.run_id, question_id, started))

    def operation(self, turn, identifier, name, question=MESSAGE):
        item = self.services.tools.connectors.get(self.org_id, identifier)
        return remote.remote_operation(turn, self.services.tools, item, RemoteChoice(item.id, item.kind, name, revision=item.revision), question)

    def use(self, turn, identifier, name, args, question=MESSAGE):
        op = self.operation(turn, identifier, name, question)
        parsed = op.schema.model_validate(args)
        op.identity(parsed)
        return asyncio.run(op.execute(parsed))

    def setting(self, key):
        return next(item for item in self.client.get(self.base + "/evaluations/tools").json() if item["key"] == key)

    def choose(self, key, mode, status=200, **body):
        response = self.client.put(f"{self.base}/evaluations/tools/{key}", json={"mode": mode, **body})
        assert response.status_code == status, response.text
        return response.json()

    def writes(self):
        with self.database() as db:
            return db.execute("select run_id, question_id from evaluation_writes order by question_id").fetchall()


def no_keys():
    return patch.object(ProviderRepository, "decrypt", side_effect=AssertionError("a key was read"))


class PracticeTests(PracticeCase):
    def test_no_twenty_change_leaves_and_no_key_is_read(self):
        item = self.connect()
        self.turn_on(*CHANGES)
        self.sent.clear()
        for name, definition in CHANGES.items():
            with self.subTest(name), no_keys():
                turn = self.turn()
                args = arguments(definition)
                (evidence,) = self.use(turn, item["id"], name, args)
                (made,) = turn.testing.calls
                assert (made.key, made.label, made.mode, made.ok) == (f"twenty.{item['id']}.{name}", definition["label"], "works", True)
                assert made.sent == args and made.returned == evidence.text
                deletes = name.startswith("delete_")
                assert turn.write_sent is not deletes and bool(turn.confirmation) is deletes
        assert self.sent == [] and self.writes() == []

    def test_the_practice_reply_has_the_shape_of_a_real_one(self):
        item = self.connect()
        self.turn_on(*CHANGES)
        create = arguments(CHANGES["create_person"])
        assert json.loads(self.use(self.turn(), item["id"], "create_person", create)[0].text) == {"created": "person", **create}
        update = {"record": "ann@example.com", "jobTitle": "Engineer"}
        practised = json.loads(self.use(self.turn(), item["id"], "update_person", update, "ann@example.com Engineer")[0].text)
        self.choose(f"twenty.{item['id']}.update_person", "real", confirmed=True)
        real = json.loads(self.use(self.turn(), item["id"], "update_person", update, "ann@example.com Engineer")[0].text)
        assert practised.keys() == real.keys() and practised["new_values"] == real["new_values"]
        assert practised["record"].items() <= real["record"].items()

    def test_a_practised_delete_shows_a_card_nobody_can_press(self):
        item = self.connect()
        self.turn_on("delete_person")
        turn = self.turn()
        self.use(turn, item["id"], "delete_person", {"record": "Ann Example"})
        assert turn.confirmation.record == {"name": "Ann Example"}
        assert (turn.confirmation.record_id, turn.confirmation.user_id) == ("", "")
        assert not self.crm.deleted

    def test_a_second_delete_of_one_batch_is_refused_and_is_no_outage(self):
        item = self.connect()
        self.turn_on("delete_person")
        op = self.operation(self.turn(), item["id"], "delete_person")
        first, second = (op.schema.model_validate({"record": record}) for record in ("Ann Example", "sara@example.com"))
        for parsed in (first, second):
            op.identity(parsed)  # A batch is checked before any of its calls runs, so both pass.
        asyncio.run(op.execute(first))
        with pytest.raises(ServiceError, match="one record") as refused:
            asyncio.run(op.execute(second))
        assert not is_down(refused.value)

    def test_no_custom_api_change_leaves_and_no_key_is_read(self):
        for method in ("POST", "PUT", "PATCH", "DELETE"):
            identifier, name = self.add_api(method)
            self.sent.clear()
            with self.subTest(method), no_keys():
                turn = self.turn()
                (evidence,) = self.use(turn, identifier, name, {"number": 42, "note": "Gate code"}, "Order 42: Gate code")
                assert json.loads(evidence.text) == {"status": 200}
                assert [(made.mode, made.sent) for made in turn.testing.calls] == [("works", {"number": 42, "note": "Gate code"})]
                assert turn.write_sent and self.sent == []
        assert self.writes() == []

    def test_the_second_lock_alone_stops_every_request(self):
        self.enterContext(patch.object(self.services.tools.limiter, "hit"))
        item = self.connect()
        self.turn_on(*CHANGES)
        apis = [self.add_api(method) for method in ("POST", "PUT", "PATCH", "DELETE")]
        self.sent.clear()
        with patch.object(ToolTest, "stops", staticmethod(lambda mode: False)):
            for name, definition in CHANGES.items():
                with self.subTest(name), pytest.raises(ServiceError, match="nothing was sent"):
                    self.use(self.turn(), item["id"], name, arguments(definition))
            for identifier, name in apis:
                with self.subTest(identifier), pytest.raises(ServiceError, match="nothing was sent"):
                    self.use(self.turn(), identifier, name, {"number": 42, "note": "Gate code"}, "Order 42: Gate code")
            # Also when only the last check before the bytes leave is still there.
            with patch.object(ToolTest, "require_real"), patch.object(
                    self.tools.repository, "remember_change", side_effect=ServiceError(409, "Not saved.")):
                with pytest.raises(ServiceError, match="Not saved"):
                    self.use(self.turn(), item["id"], "create_person", arguments(CHANGES["create_person"]))
        assert self.sent == [] and self.writes() == []

    def test_a_turn_without_settings_sends_nothing(self):
        item = self.connect()
        self.turn_on("find_people", "create_person")
        self.sent.clear()
        for name, args in (("find_people", {"query": "Ann"}), ("create_person", arguments(CHANGES["create_person"]))):
            turn = self.turn()
            turn.testing = ToolTest()
            with pytest.raises(Notice):
                self.use(turn, item["id"], name, args)
        assert self.sent == []

    def test_a_failing_practice_reads_like_an_outage_and_changes_nothing(self):
        identifier, name = self.add_api("POST")
        key = f"api.{identifier}.{name}"
        self.choose(key, "fails")
        self.sent.clear()
        turn = self.turn()
        with pytest.raises(Notice, match="Could not use this service"):
            self.use(turn, identifier, name, {"number": 42, "note": "Gate code"}, "Order 42: Gate code")
        assert [(made.mode, made.ok, made.returned) for made in turn.testing.calls] == [("fails", False, None)]
        assert self.sent == [] and not turn.write_sent

    def test_a_person_can_write_the_reply(self):
        identifier, name = self.add_api("GET")
        assert self.choose(f"api.{identifier}.{name}", "reply", reply="No customer found")["reply"] == "No customer found"
        self.sent.clear()
        with no_keys():
            (evidence,) = self.use(self.turn(), identifier, name, {"number": 42, "note": "x"}, "Order 42 x")
        assert evidence.text == "No customer found" and self.sent == []

    def test_web_tools_follow_their_setting_before_a_key_is_read(self):
        self.web_tools()
        connection = next(item for item in self.services.tools.web_catalog(self.org_id)["integrations"] if item["id"] == "contextdev")

        def search(turn):
            op = web_operation(turn, self.services.tools, "AI news", set(), "search_web", connection)
            args = WebSearch(query="AI news")
            op.identity(args)
            return asyncio.run(op.execute(args))

        with self.search() as send:
            assert self.setting("web.search_web")["mode"] == "real"
            assert search(self.turn())[0].text and send.call_count == 1
            self.choose("web.search_web", "reply", reply="Nothing new today")
            with no_keys():
                assert search(self.turn())[0].text == "Nothing new today"
            self.choose("web.search_web", "fails")
            with no_keys(), pytest.raises(Notice):
                search(self.turn())
            with patch.object(ToolTest, "stops", staticmethod(lambda mode: False)), pytest.raises(ServiceError, match="nothing was sent"):
                search(self.turn())
            assert send.call_count == 1

    def test_a_normal_chat_is_not_touched(self):
        self.connect()
        self.turn_on("create_person")
        key = f"twenty.{self.view()['id']}.create_person"
        self.choose(key, "fails")
        question = "Add Sara Khan, sara@example.com"
        values = {"firstName": "Sara", "lastName": "Khan", "email": "sara@example.com"}
        answered = self.ask(question, call(self.names["create_person"], **values), final("Added Sara.", [], "conversation"))
        assert chat_result(answered)["answer"] == "Added Sara." and len(self.crm.writes) == 1
        assert self.writes() == []


class SettingTests(PracticeCase):
    def test_every_tool_starts_on_what_is_safe_for_it(self):
        item = self.connect()
        self.turn_on("find_people", "create_person", "delete_person")
        self.web_tools()
        reads = self.add_api("GET")
        settings = {tool["key"]: tool for tool in self.client.get(self.base + "/evaluations/tools").json()}
        crm = f"twenty.{item['id']}."
        assert list(settings) == ["knowledge", "web.search_web", "web.search_news", f"api.{reads[0]}.{reads[1]}",
                                  crm + "find_people", crm + "create_person", crm + "delete_person"]
        found = {key: (tool["mode"], tool["choices"], tool["changes_data"]) for key, tool in settings.items()}
        reading = ("real", ["real", "fails", "reply"], False)
        assert found["knowledge"] == ("real", ["real"], False)
        assert found["web.search_web"] == found[crm + "find_people"] == found[f"api.{reads[0]}.{reads[1]}"] == reading
        assert found[crm + "create_person"] == ("works", ["real", "works", "fails", "reply"], True)
        assert found[crm + "delete_person"] == ("works", ["works", "fails"], True)
        assert (settings[crm + "create_person"]["label"], settings[crm + "create_person"]["app"]) == ("Create a person", "Twenty")

    def test_real_is_chosen_once_with_a_confirmation_and_then_sends(self):
        item = self.connect()
        self.turn_on("create_person")
        key = f"twenty.{item['id']}.create_person"
        assert "Confirm" in self.choose(key, "real", status=422)["detail"]
        assert self.setting(key)["mode"] == "works"
        self.choose(key, "real", confirmed=True)
        self.crm.requests.clear()
        turn = self.turn()
        self.use(turn, item["id"], "create_person", arguments(CHANGES["create_person"]))
        assert len(self.crm.writes) == 1 and turn.testing.calls[0].mode == "real"
        assert self.writes() == [("run", "question")]

    def test_a_change_is_remembered_before_it_leaves(self):
        item = self.connect()
        self.turn_on("create_person")
        self.choose(f"twenty.{item['id']}.create_person", "real", confirmed=True)
        self.crm.fail = [httpx.ReadError("the answer was lost")]
        with pytest.raises(ServiceError):
            self.use(self.turn(), item["id"], "create_person", arguments(CHANGES["create_person"]))
        assert self.writes() == [("run", "question")]

    def test_a_delete_is_never_real(self):
        item = self.connect()
        self.turn_on("delete_person")
        key = f"twenty.{item['id']}.delete_person"
        assert "always on Practice" in self.choose(key, "real", status=422, confirmed=True)["detail"]
        self.choose(key, "reply", status=422, reply="Gone")
        self.choose(key, "fails")
        with self.database() as db:
            db.execute("update evaluation_tools set mode = 'real', connection_hash = 'x' where key = %s", (key,))
        assert self.setting(key)["mode"] == "works"
        self.sent.clear()
        self.use(self.turn(), item["id"], "delete_person", {"record": "Ann Example"})
        assert self.sent == []

    def test_another_key_address_or_definition_goes_back_to_practice(self):
        item = self.connect()
        self.turn_on("create_person")
        crm = f"twenty.{item['id']}.create_person"
        identifier, name = self.add_api("POST")
        api = f"api.{identifier}.{name}"
        path = f"{self.tools_url}/connectors/{identifier}"

        def edit(**changes):
            revision = next(c for c in self.client.get(self.tools_url).json()["connectors"] if c["id"] == identifier)["revision"]
            body = {**API, "name": "Orders POST", "method": "POST", "url": "https://orders.example.org/orders/{number}", "body": ["note"],
                    "headers": {}, "keep": ["X-Api-Key"], "revision": revision, **changes}
            response = self.client.put(path, json=body)
            assert response.status_code == 200, response.text

        changes = [
            (crm, lambda: self.connect(method="put", status=200)),
            (api, lambda: self.client.put(path + "/credentials", json={"headers": {"X-Api-Key": "another-key"}}).raise_for_status()),
            (api, lambda: edit(description="Change it differently.")),
            (api, lambda: edit(url="https://orders.example.org/live/{number}")),
        ]
        for key, change in changes:
            with self.subTest(key):
                self.choose(key, "real", confirmed=True)
                assert (self.setting(key)["mode"], self.setting(key)["reset"]) == ("real", False)
                change()
                if key == api:
                    view = next(c for c in self.client.get(self.tools_url).json()["connectors"] if c["id"] == identifier)
                    self.client.patch(path, json={"name": name, "revision": view["revision"], "enabled": True}).raise_for_status()
                assert (self.setting(key)["mode"], self.setting(key)["reset"]) == ("works", True)
                self.sent.clear()
                target = (item["id"], "create_person", arguments(CHANGES["create_person"])) if key == crm else (
                    identifier, name, {"number": 42, "note": "Call"})
                self.use(self.turn(), *target, question=MESSAGE + " 42")
                assert self.sent == []

    def test_a_key_changed_during_a_call_sends_nothing(self):
        item = self.connect()
        self.turn_on("create_person")
        self.choose(f"twenty.{item['id']}.create_person", "real", confirmed=True)
        self.crm.requests.clear()
        headers = self.services.tools.connectors.get(self.org_id, item["id"]).encrypted_headers
        real = self.services.tools.providers.decrypt

        def swapped(value):
            # Another admin saves the live key between the first lock and the request.
            self.services.tools.connectors.replace_credentials(
                self.org_id, item["id"], self.services.tools.providers.encrypt(json.dumps({"Authorization": f"Bearer {KEY}"})))
            return real(value)

        with patch.object(self.services.tools.providers, "decrypt", side_effect=swapped), pytest.raises(ServiceError):
            self.use(self.turn(), item["id"], "create_person", arguments(CHANGES["create_person"]))
        assert self.services.tools.connectors.get(self.org_id, item["id"]).encrypted_headers != headers
        assert self.crm.requests == [] and self.writes() == []

    def test_a_reply_has_limits(self):
        identifier, name = self.add_api("POST")
        self.web_tools()
        key = f"api.{identifier}.{name}"
        self.choose(key, "reply", status=422)
        self.choose(key, "reply", status=422, reply="é" * 4001)
        self.choose(key, "reply", reply="é" * 4000)
        for secret in (API_KEY, "test-only"):
            refused = self.choose(key, "reply", status=422, reply=f"The key is {secret}.")
            assert "saved key" in refused["detail"] and secret not in str(refused)
        assert self.setting(key)["reply"] == "é" * 4000
        self.choose("unknown", "fails", status=404)
        self.choose("knowledge", "fails", status=422)
        self.choose("web.search_web", "works", status=422)

    def test_a_removed_connection_takes_its_settings_along(self):
        identifier, name = self.add_api("POST")
        self.choose(f"api.{identifier}.{name}", "reply", reply="Private text")
        self.client.delete(f"{self.tools_url}/connectors/{identifier}").raise_for_status()
        with self.database() as db:
            assert db.execute("select count(*) from evaluation_tools").fetchone()[0] == 0

    def test_a_tool_of_a_version_is_listed_while_draft_chat_has_it_off(self):
        item = self.connect()
        self.turn_on("create_person")
        self.upload()
        self.make("With Twenty", {"knowledge": True, "web": [], "operations": [{"connector_id": item["id"], "name": "create_person"}]})
        view = self.view()
        self.client.patch(f"{self.tools_url}/connectors/{item['id']}", json={
            "name": "create_person", "revision": view["revision"], "enabled": False}).raise_for_status()
        assert self.setting(f"twenty.{item['id']}.create_person")["mode"] == "works"

    def test_members_read_and_organizations_are_apart(self):
        item = self.connect()
        self.turn_on("create_person")
        key = f"twenty.{item['id']}.create_person"
        self.choose(key, "fails")
        other = self.base_of(self.create_org("Other"))
        assert [tool["key"] for tool in self.client.get(other + "/evaluations/tools").json()] == ["knowledge"]
        assert self.client.put(f"{other}/evaluations/tools/{key}", json={"mode": "works"}).status_code == 404
        assert self.setting(key)["mode"] == "fails"
        with self.database() as db:
            db.execute("update memberships set role='member' where org_id=%s", (self.org_id,))
        assert self.setting(key)["mode"] == "fails"
        self.choose(key, "works", status=403)
        assert self.client.get(f"{self.base_of('unknown')}/evaluations/tools").status_code == 404
