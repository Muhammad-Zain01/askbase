"""Scripted test gateway plus an opt-in local handler and SQL bridge. No remote services."""
from copy import deepcopy


def target(action="select", identifier="123"):
    def column(name, **values):
        return {**dict(name=name, type="text", format="text_-1", input=False, filter=False, output=False,
                       generated=False, default=False, nullable=False, unique=False, choices=[], required=False), **values}

    return dict(id=identifier, name="complaints", kind="function" if action == "rpc" else "table", action=action,
                revision="1_", public=action in ("select", "rpc", "insert"), columns=[
                    column("reference", output=True, unique=True, filter=action in ("select", "update")),
                    column("status", output=action != "count", filter=action in ("select", "count"),
                           input=action in ("update", "insert", "rpc"), required=action in ("insert", "rpc"))])


def specification(action="select", **values):
    mappings = []
    if action in ("select", "count"):
        mappings.append(dict(name="status", op="eq", fixed="open"))
    else:
        mappings.append(dict(name="status", op="value", parameter="status"))
    if action == "update":
        mappings.append(dict(name="reference", op="eq", parameter="reference"))
    return {**dict(label="Check complaints", target=target(action), mappings=mappings,
                   fields=[] if action == "count" else ["reference"]), **values}


class Gateway:
    def __init__(self):
        self.objects = [target(action) for action in ("select", "count", "insert", "update", "rpc")]
        self.receipts = {}
        self.calls = []

    def __call__(self, data):
        self.calls.append(deepcopy(data))
        op = data["op"]
        if op == "inspect":
            return {"count": len(self.objects), "schema": "askbase"}
        if op == "discover":
            start = data["offset"]
            return dict(revision="a" * 64, objects=self.objects[start:start + 100], total=len(self.objects))
        if op == "describe":
            return next(o for o in self.objects if o["id"] == data["id"] and o["action"] == data["action"])
        if op == "validate":
            return {"status": "valid"}
        if op == "receipt":
            return self.receipts.get(data["request_id"], {"status": "unknown"})
        assert op == "execute"
        action = data["target"]["action"]
        row = {"count": 3} if action == "count" else {f: "ABC" for f in data["fields"]}
        result = dict(status="completed", rows=[row], more=False)
        if action not in ("select", "count"):
            assert data["request_id"] not in self.receipts
            self.receipts[data["request_id"]] = result
        return result


def browser_gateway(resources, *, booking):
    """Use either scripted metadata or the actual handler against preinstalled disposable grants."""
    import json
    import os
    import subprocess
    from pathlib import Path
    from unittest.mock import patch

    import httpx
    import psycopg

    gateway = Gateway()
    gateway.local_sql = os.getenv("ASKBASE_GATEWAY_TEST") == "isolated"
    if booking and not gateway.local_sql:
        raise RuntimeError("SBR requires isolated gateway templates and ASKBASE_GATEWAY_TEST=isolated.")
    if not gateway.local_sql:
        insert = gateway.objects[2]
        insert["columns"][1]["name"] = "description"
        insert["columns"].append(dict(insert["columns"][1], name="category"))
        def scripted(request):
            data = json.loads(request.content)
            assert request.headers["authorization"] == "Bearer ab1_" + "0" * 64
            assert request.headers["x-askbase-binding"] == "tenant-one"
            return httpx.Response(200, json=dict(protocol=1, project=data["project"], org=data["org"],
                                                   binding="tenant-one", data=gateway(data)))

        resources.enter_context(patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]))
        resources.enter_context(patch("app.tools.outbound.httpx.AsyncHTTPTransport",
                                      side_effect=lambda **_: httpx.MockTransport(scripted)))
        gateway.verify = lambda: None
        return gateway

    db = resources.enter_context(psycopg.connect(os.environ["TEST_DATABASE_URL"], autocommit=True))
    from uuid import uuid4
    gateway.slots = ["slot" + uuid4().hex[:8] for _ in range(2)] if booking else []
    for code in gateway.slots:
        db.execute("insert into askbase.slots(code, starts_at) values (%s, now()+interval '1 day')", (code,))
    start = db.execute("select count(*) from askbase.complaints").fetchone()[0]

    def respond(request):
        data = json.loads(request.content)
        gateway.calls.append(data)
        if not hasattr(gateway, "org"):
            gateway.org = data["org"]
        result = subprocess.run(["node", "backend/tests/supabase_gateway.mjs", "bridge"],
                                cwd=Path(__file__).resolve().parents[2], timeout=8, check=True,
                                text=True, capture_output=True,
                                input=json.dumps(dict(body=request.content.decode(), headers=dict(request.headers),
                                                      org=gateway.org)))
        response = json.loads(result.stdout)
        if data.get("request_id") and response["status"] == 200:
            gateway.receipts[data["request_id"]] = response["body"]["data"]
        return httpx.Response(response["status"], json=response["body"])

    def verify():
        assert db.execute("select count(*) from askbase.complaints").fetchone()[0] == start + 2
        bookings = set()
        for identifier, receipt in gateway.receipts.items():
            row = db.execute("select outcome from askbase_private.receipts where binding='tenant-one' and request_id=%s",
                             (identifier,)).fetchone()
            assert row == (receipt,)
            if "status" in receipt["rows"][0]:
                assert receipt["rows"] == [{"status": "closed"}]
                change, = [c for c in gateway.calls if c.get("request_id") == identifier]
                assert db.execute("select status from askbase.complaints where reference=%s",
                                  (change["filters"][0]["value"],)).fetchone() == ("closed",)
                continue
            ref = receipt["rows"][0]["reference"]
            reservation = db.execute("select code, contact from askbase.slots where confirmation=%s", (ref,)).fetchone()
            if reservation:
                assert reservation[1] == "test@example.invalid"
                bookings.add(reservation[0])
            else:
                assert db.execute("select category, description from askbase.complaints where reference=%s",
                                  (ref,)).fetchone() == ("Demo", "open")
        assert bookings == set(gateway.slots)

    gateway.verify = verify
    resources.enter_context(patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]))
    resources.enter_context(patch("app.tools.outbound.httpx.AsyncHTTPTransport",
                                  side_effect=lambda **_: httpx.MockTransport(respond)))
    return gateway
