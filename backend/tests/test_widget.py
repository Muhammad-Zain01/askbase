"""Independent browser surfaces, including URLs issued by pre-split installations."""
from unittest.mock import patch

from support import chat_result
from tests.version_names import named
from test_assistant import AssistantCase


class WidgetTests(AssistantCase):
    def test_widget_has_its_own_surface_and_switch(self):
        created = self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"})
        self.assertEqual(created.status_code, 201, created.text)
        widget = created.json()
        self.assertFalse(widget["enabled"])
        url = f"/api/v1/public/widgets/{widget['id']}"
        admin = self.channel_url("widget")
        self.assertEqual(self.client.patch(admin, json={"enabled": True}).status_code, 409)
        self.go_live()
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(admin, json={"enabled": True}).status_code, 200)
        self.assertEqual(self.client.get(url).status_code, 200)
        for wrong in (self.public().replace("channels", "widgets"), url.replace("widgets", "channels")):
            self.assertEqual(self.client.get(wrong).status_code, 404)
            self.assertEqual(self.client.post(wrong + "/chat", json={"question": "How long?"}).status_code, 404)
        self.share(False)
        self.assertEqual(self.client.get(self.public()).status_code, 404)
        self.assertEqual(chat_result(self.client.post(url + "/chat", json={"question": "How long?"}))["version"], 1)

    def test_widget_settings_history_version_and_tenant_boundaries(self):
        self.go_live()
        self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).raise_for_status()
        widget = self.channel_id("widget")
        admin = self.channel_url("widget")
        public = f"/api/v1/public/widgets/{widget}"
        other = self.base_of(self.create_org("Other"))
        assert self.client.patch(f"{other}/channels/{widget}", json={"enabled": True}).status_code == 404
        assert self.client.delete(f"{other}/channels/{widget}").status_code == 404
        with patch.object(self.services.members, "role_in", return_value="member"):
            assert self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "B"}).status_code == 403
            assert self.client.patch(admin, json={"enabled": True}).status_code == 403
        self.client.patch(self.channel_url("web"), json={"config": {"title": "  Help   desk "}}).raise_for_status()
        self.client.patch(admin, json={"enabled": True, "instructions": "Shop instructions.",
                                      "config": {"welcome": "Welcome!", "autofocus": False}}).raise_for_status()
        config = self.client.patch(admin, json={"config": {"allowed_origins": ["https://shop.example"]}}).json()["config"]
        assert config == {"welcome": "Welcome!", "autofocus": False, "allowed_origins": ["https://shop.example"]}
        assert self.client.get(public).json() == {"name": "Acme", "show_sources": True, "welcome": "Welcome!", "autofocus": False}
        assert self.client.get(self.public()).json() == {"name": "Help desk", "show_sources": True}
        assert self.client.put(admin + "/version", json={"version": 999}).status_code == 404
        self.client.put(admin + "/version", json={"version": 1}).raise_for_status()
        self.client.post(f"{self.base}/versions", json=named()).raise_for_status()

        def ask(path):
            return chat_result(self.client.post(path + "/chat", json={"question": "How long?"}))

        answer = ask(public)
        assert answer["version"] == 1
        assert "Shop instructions." in self.provider.requests[-1][1]["messages"][0]["content"]
        assert ask(self.public())["version"] == 2
        assert "Shop instructions." not in self.provider.requests[-1][1]["messages"][0]["content"]
        suffix = f"/answers/{answer['id']}/feedback"
        assert self.client.post(self.public() + suffix, json={"value": "up"}).status_code == 404
        assert self.client.post(public + suffix, json={"value": "up"}).status_code == 204
        self.client.put(admin + "/version", json={"version": None}).raise_for_status()
        assert ask(public)["version"] == 2
        self.client.delete(admin).raise_for_status()
        assert self.client.get(public).status_code == 404
        assert self.client.get(self.public()).status_code == 200
        with self.database() as db:
            assert db.execute("SELECT channel_id, channel_kind, feedback FROM visitor_exchanges WHERE org_id=%s AND id=%s",
                              (self.org_id, answer["id"])).fetchone() == (None, "widget", "up")

    def test_browser_appearance_is_scoped_and_launcher_is_public_presets_only(self):
        self.go_live()
        self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).raise_for_status()
        widget = self.channel_url("widget")
        web = self.channel_url("web")
        public = f"/api/v1/public/widgets/{self.channel_id('widget')}"
        launcher = public + "/launcher"
        link = {"label": "Help", "url": "https://example.org/faq?a=1#help"}
        common = {"header": "solid", "icon": "chat", "color": "teal", "links": [link]}
        style = dict(common, side="left", shape="circle", spacing=24, button_radius=12, panel_radius=20)
        config = {"appearance": style, "header_title": "Shop help"}
        other = self.base_of(self.create_org("Other"))
        assert self.client.patch(f"{other}/channels/{self.channel_id('widget')}", json={"config": config}).status_code == 404
        with patch.object(self.services.members, "role_in", return_value="member"):
            assert self.client.patch(widget, json={"config": config}).status_code == 403
        self.client.patch(widget, json={"config": config, "instructions": "Private."}).raise_for_status()
        assert self.client.get(launcher).json() == {}
        self.client.patch(widget, json={"enabled": True, "config": {"allowed_origins": ["https://shop.example"]}}).raise_for_status()
        assert self.client.get(public).json() == {"name": "Shop help", "appearance": style, "welcome": "",
                                                  "autofocus": True, "show_sources": True}
        response = self.client.get(launcher)
        assert response.headers["access-control-allow-origin"] == "*"
        sizes = ("spacing", "button_radius", "panel_radius")
        assert response.json() == {key: style[key] for key in ("color", "icon", "side", "shape", *sizes)}
        self.client.patch(web, json={"config": {"appearance": common, "welcome": "Hello!"}}).raise_for_status()
        self.client.patch(web, json={"config": {"title": "Web"}}).raise_for_status()
        assert self.client.get(self.public()).json() == {"name": "Web", "welcome": "Hello!", "appearance": common,
                                                       "show_sources": True}
        assert self.client.get(launcher.replace(self.channel_id("widget"), self.channel_id("web"))).json() == {}
        assert self.client.patch(web, json={"config": {"appearance": style}}).status_code == 422
        custom = dict(style, color="#ffd400")
        self.client.patch(widget, json={"config": {"appearance": custom}}).raise_for_status()
        assert self.client.get(launcher).json()["color"] == self.client.get(public).json()["appearance"]["color"] == "#ffd400"
        self.client.patch(web, json={"config": {"appearance": dict(common, color="#ffd400")}}).raise_for_status()
        assert self.client.get(self.public()).json()["appearance"]["color"] == "#ffd400"
        self.client.patch(widget, json={"config": {"appearance": style}}).raise_for_status()
        for invalid in ({"color": "url(evil)"}, {"color": "#fff"}, {"color": "#FFD400"}, {"color": "#ffd400\n"},
                        {"color": "#ffd400;top:0"}, {"color": "red"}, {"color": ""}, {"side": "center"}, {"icon": "<svg>"}, {"shape": "large"},
                        {"spacing": 65}, {"spacing": -1}, {"button_radius": 21}, {"panel_radius": 33},
                        {"spacing": "16px"}, {"panel_radius": 1.5}, {"button_radius": True}, {"spacing": None},
                        {"links": [link] * 3}, {"links": [dict(link, label="  ")]}, {"css": "body {}"}):
            assert self.client.patch(widget, json={"config": {"appearance": {**style, **invalid}}}).status_code == 422
        for url in ("http://example.org", "javascript:alert(1)", "//example.org", "https://u:p@a.com",
                    "https://", "https://example.org:65536", "https://a.com\\@b.com", "https://a.com/\n"):
            bad = dict(common, links=[dict(link, url=url)])
            assert self.client.patch(web, json={"config": {"appearance": bad}}).status_code == 422
        assert self.client.get(public).json()["appearance"] == style
        hidden = dict(style, header="hidden")
        saved = self.client.patch(widget, json={"config": {"appearance": hidden}}).json()
        assert saved["config"]["appearance"]["links"] == [link]
        assert self.client.get(public).json()["appearance"]["links"] == []
        # A widget saved before the sizes existed keeps its look, without a migration.
        with self.database() as db:
            for size in sizes:
                db.execute("UPDATE channels SET config = jsonb_set(config::jsonb, '{appearance}', (config::jsonb->'appearance') - %s::text)::json "
                           "WHERE org_id=%s AND id=%s", (size, self.org_id, self.channel_id("widget")))
        old = {"spacing": 16, "button_radius": 6, "panel_radius": 6}
        assert {key: self.client.get(launcher).json()[key] for key in sizes} == old
        assert {key: self.client.get(public).json()["appearance"][key] for key in sizes} == old
        self.client.patch(widget, json={"enabled": False}).raise_for_status()
        assert self.client.get(launcher).json() == {}
