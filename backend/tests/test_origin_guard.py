"""The origin guard on a published instance: the public address and the installation's own loopback address may write;
every other website may not, except through the visitor doors."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.origin_guard import install_origin_guard

PUBLIC = "https://askbase.example.com"


def client(base_url: str, public_url: str = PUBLIC) -> TestClient:
    app = FastAPI()
    install_origin_guard(app, public_url)
    app.post("/api/v1/orgs")(lambda: {"ok": True})
    app.post("/api/v1/public/channels/x/chat")(lambda: {"ok": True})
    return TestClient(app, base_url=base_url)


def status(base_url: str, origin: str, path: str = "/api/v1/orgs", public_url: str = PUBLIC) -> int:
    return client(base_url, public_url).post(path, headers={"Origin": origin}).status_code


def test_the_public_address_may_write():
    assert status(PUBLIC, PUBLIC) == 200


def test_the_installation_opened_on_its_own_machine_may_write():
    for address in ("http://127.0.0.1:8000", "http://localhost:8000", "http://[::1]:8000"):
        assert status(address, address) == 200, address


def test_other_websites_are_refused_even_against_the_local_address():
    assert status("http://127.0.0.1:8000", "https://evil.example.com") == 403
    assert status("http://127.0.0.1:8000", "http://127.0.0.1:9999") == 403, "another local port is another website"
    assert status(PUBLIC, "http://127.0.0.1:8000") == 403, "a local page cannot write through the public address"


def test_a_domain_that_resolves_to_this_machine_is_not_trusted():
    assert status("http://rebound.example.com:8000", "http://rebound.example.com:8000") == 403


def test_visitor_doors_and_unpublished_instances_are_unchanged():
    assert status("http://127.0.0.1:8000", "https://evil.example.com", "/api/v1/public/channels/x/chat") == 200
    assert status("http://127.0.0.1:8000", "https://evil.example.com", public_url="") == 200
