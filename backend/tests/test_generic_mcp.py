import json
from unittest.mock import patch

import httpx

from test_connectors import ConnectorCase


class DiscoveryTests(ConnectorCase):
    def setUp(self):
        super().setUp()
        self.url = self.path + "/connectors"
        self.body = dict(kind="mcp", name="Catalog", shared=True, url="https://catalog.example.org/mcp",
                         headers={"X-Api-Key": "test-credential"})

    def preview(self):
        response = self.client.post(self.url + "/test", json=self.body)
        assert response.status_code == 200, response.text
        assert "test-credential" not in response.text
        return dict(self.body, preview=response.json()["preview"])

    def test_preview_binding_replay_and_refresh(self):
        body = self.preview()
        other = self.base_of(self.create_org("Other")) + "/tools/connectors"
        assert self.client.post(other, json=body).status_code == 409
        assert self.client.post(self.url, json=dict(body, name="Tampered")).status_code == 409
        assert self.client.post(self.url, json=body).status_code == 409
        body = self.preview()
        self.description = "Changed"
        assert self.client.post(self.url, json=body).status_code == 409
        body = self.preview()
        made = self.client.post(self.url, json=body)
        assert made.status_code == 201, made.text
        assert self.client.post(self.url, json=body).status_code == 409
        item = made.json()["connector"]
        assert not item["tools"] and len(item["sources"]) == 2
        endpoint = self.url + "/" + item["id"]
        with patch.object(self, "respond", return_value=httpx.Response(503)):
            assert self.client.post(endpoint + "/refresh").status_code == 502
        assert self.client.get(self.path).json()["connectors"] == [item]
        assert self.client.put(endpoint + "/credentials", json={"headers":{"X-Api-Key":"second-key"}}).status_code == 204
        assert self.client.get(self.path).json()["connectors"][0]["revision"] != item["revision"]
        assert {json.loads(r.content)["method"] for r in self.sent} == {"initialize", "notifications/initialized", "tools/list"}
        assert self.sent[-1].headers["X-Api-Key"] == "second-key"

    def test_block_management_endpoints_and_header_overrides(self):
        for change in ({"url": "https://mcp.supabase.com/mcp"}, {"url":"https://api.supabase.com/"},
                       {"headers":{"Mcp-Session-Id":"abc"}},{"headers":{"X-HTTP-Method-Override":"POST"}},
                       {"token":"abc"}):
            assert self.client.post(self.url+"/test", json=dict(self.body, **change)).status_code == 422
        assert not self.sent

    def test_two_servers_actor_credential_and_catalog_limits(self):
        from support import PASSWORD, OWNER_EMAIL
        body = self.preview()
        assert self.client.post(self.url, json=dict(body, headers={"X-Api-Key":"other-key"})).status_code == 409
        account = {"email": "admin@example.org", "password": PASSWORD}
        user = self.client.post(self.base + "/members", json=account).json()["user_id"]
        assert self.client.patch(self.base + "/members/" + user, json={"role": "admin"}).status_code == 204
        body = self.preview()
        assert self.client.post("/api/v1/auth/login", json=account).status_code == 200
        assert self.client.post(self.url, json=body).status_code == 409
        assert self.client.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": PASSWORD}).status_code == 200
        first = self.client.post(self.url, json=body).json()["connector"]
        other = dict(self.body, name="Second", url="https://second.example.org/mcp", headers={})
        second = self.client.post(self.url, json=other).json()["connector"]
        assert first["id"] != second["id"] and first["sources"] == second["sources"]
        assert all(s["effect"] == "unknown" for s in first["sources"])
        assert not any(b"tools/call" in r.content for r in self.sent)
        assert "Authorization" not in self.sent[-1].headers

    def test_pages_and_names(self):
        from app.tools.remote import discover
        from app.core.errors import ServiceError
        import asyncio
        from unittest.mock import AsyncMock
        for count, per_page, fails in [(4,16,False),(5,1,True),(1,65,True),(2,0,True)]:
            pages = [{"nextCursor": str(i) if i < count-1 else None,
                      "tools": [{"name": f"read_{i}_{j}" if per_page else "same",
                                 "inputSchema":{"type":"object"}} for j in range(per_page or 1)]}
                     for i in range(count)]
            session = AsyncMock()
            session.list_tools.side_effect = pages
            if fails:
                with self.assertRaises(ServiceError):
                    asyncio.run(discover(session,None))
            else:
                assert len(asyncio.run(discover(session,None))) == 64
            assert session.list_tools.call_count <= 4
