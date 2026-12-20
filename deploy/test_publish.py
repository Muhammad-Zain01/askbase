import unittest
from unittest.mock import patch

import publish

SHA = "a" * 40
DIGEST = "sha256:" + "b" * 64
REPO = "Owner/AskBase"
IMAGE = "ghcr.io/owner/askbase"
VERSION = "0.1.0"


class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.events = []
        self.tag = None
        self.existing = None
        self.head = SHA
        self.image_exists = False
        self.available = True
        self.labels = {"org.opencontainers.image.revision": SHA,
                       "org.opencontainers.image.source": f"https://github.com/{REPO}",
                       "org.opencontainers.image.version": VERSION}
        for name, func in (("api", self.api), ("pull", self.pull), ("output", self.command_output)):
            mocked = patch.object(publish, name, side_effect=func)
            self.addCleanup(mocked.stop)
            mocked.start()

    def api(self, endpoint, **fields):
        if endpoint.endswith("/git/ref/heads/main"):
            return {"object": {"sha": self.head}}
        if "/git/ref/tags/" in endpoint:
            return self.tag
        if "/releases/tags/" in endpoint:
            return self.existing
        if endpoint.endswith("/git/refs"):
            self.events.append(("ref", fields["ref"], fields["sha"]))
            self.tag = {"object": {"sha": fields["sha"]}}
            return self.tag
        if endpoint.endswith("/releases"):
            self.events.append(("release", fields["tag_name"]))
            if not self.available:
                raise RuntimeError("API offline")
            self.existing = fields
            return fields
        self.fail(endpoint)

    def pull(self, address):
        self.assertEqual(address, IMAGE + ":" + VERSION)
        return self.image_exists

    def command_output(self, *args):
        import json
        if args[:3] == ("docker", "image", "inspect"):
            return json.dumps([{"Config": {"Labels": self.labels}, "RepoDigests": [IMAGE + "@" + DIGEST]}])
        if args[:2] == ("docker", "push"):
            self.events.append(("push", args[-1]))
            self.image_exists = True
        elif args[:2] != ("docker", "tag"):
            self.fail(args)
        return ""

    def publish(self):
        with patch("builtins.print"):
            publish.publish(REPO, SHA, VERSION, "Test notes", "tested-app")

    def test_publication_order_and_idempotent_retry(self):
        self.publish()
        self.assertEqual(self.events, [("push", IMAGE + ":" + VERSION), ("ref", "refs/tags/v0.1.0", SHA),
                                       ("release", "v0.1.0"), ("push", IMAGE + ":latest")])
        self.assertIn(IMAGE + "@" + DIGEST, self.existing["body"])
        self.assertIn("Test notes", self.existing["body"])
        self.events.clear()
        self.publish()
        self.assertEqual(self.events, [("push", IMAGE + ":latest")])

    def test_partial_failure_does_not_promote_latest(self):
        self.available = False
        with self.assertRaises(RuntimeError):
            self.publish()
        self.assertEqual(len(self.events), 3)
        self.available = True
        self.events.clear()
        self.publish()
        self.assertEqual(self.events, [("release", "v0.1.0"), ("push", IMAGE + ":latest")])

    def test_reject_old_commit_or_conflicting_ref_before_writes(self):
        self.head = "b" * 40
        with self.assertRaises(ValueError):
            self.publish()
        self.head = SHA
        self.tag = {"object": {"sha": "c" * 40}}
        with self.assertRaises(ValueError):
            self.publish()
        self.assertFalse(self.events)

    def test_reject_mismatched_image_or_missing_released_image(self):
        self.image_exists = True
        self.labels["org.opencontainers.image.revision"] = "d" * 40
        with self.assertRaises(ValueError):
            self.publish()
        self.image_exists = False
        self.tag = {"object": {"sha": SHA}}
        self.existing = {"body": "Different release"}
        with self.assertRaises(ValueError):
            self.publish()
        self.assertFalse(self.events)


class ClientTests(unittest.TestCase):
    @patch("publish.subprocess.run")
    def test_registry_network_or_auth_error_is_not_an_unused_tag(self, run):
        run.return_value.returncode = 1
        for error in ("denied: unauthorized", "timeout", "no such host"):
            run.return_value.stderr = error
            with self.assertRaises(RuntimeError):
                publish.pull(IMAGE)
        for error in ("manifest unknown", f"failed to resolve reference: {IMAGE}: not found"):
            run.return_value.stderr = error
            self.assertFalse(publish.pull(IMAGE))

    @patch("publish.subprocess.run")
    def test_only_missing_tag_lookups_are_optional(self, run):
        run.return_value.returncode = 1
        run.return_value.stderr = "gh: Not Found (HTTP 404)"
        self.assertIsNone(publish.api("repos/owner/project/releases/tags/v0.1.0"))
        with self.assertRaises(RuntimeError):
            publish.api("repos/owner/project/git/ref/heads/main")
        run.return_value.stderr = "gh: Forbidden (HTTP 403)"
        with self.assertRaises(RuntimeError):
            publish.api("repos/owner/project/releases/tags/v0.1.0")
