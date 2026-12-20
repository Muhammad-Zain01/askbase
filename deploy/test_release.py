"""Offline tests. Never invoke a registry, publish a tag or create a GitHub release."""
import unittest
from unittest.mock import patch

import release


SHA = "a" * 40
REPO = "Owner/AskBase"
PR = dict(title="Release v1.10.0", base={"ref": "main"},
          head={"ref": "dev", "repo": {"full_name": REPO}},
          merge_commit_sha=SHA, merged_at="2026-01-01T00:00:00Z")


class ReleasePolicy(unittest.TestCase):
    def test_first_release_and_numeric_order(self):
        for old in (None, "1.9.0"):
            release.validate("1.10.0", old, "Release notes", ["v1.9.0", "preview"], [])
        for value in ("", "1", "1.2", "v1.2.3", "1.0.0-rc1", "01.2.3", "0.0.0", "1.2.3\nmore"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                release.validate(value, None, "OK", [], [])

    def test_reject_stale_missing_notes_and_migration_rewrites(self):
        for old, notes, tags, changes in (
            ("1.10.0", "OK", [], []), ("2.0.0", "OK", [], []),
            (None, "   ", [], []), (None, "OK", ["v1.10.0"], []),
            ("1.0.0", "OK", ["v2.0.0"], []),
            ("1.0.0", "OK", [], ["M\told.py"]), ("1.0.0", "OK", [], ["D\told.py"]),
        ):
            with self.subTest(old=old, tags=tags, changes=changes), self.assertRaises(ValueError):
                release.validate("1.10.0", old, notes, tags, changes)
        release.validate("1.10.0", "1.9.0", "OK", [], ["A\tnew.py"])

    def test_only_same_repo_dev_with_matching_title_and_target(self):
        release.check_pr(PR, REPO, "1.10.0")
        for change in (dict(title="Release v1.9.0"), dict(base={"ref": "dev"}),
                       dict(head={"ref": "feature", "repo": {"full_name": REPO}}),
                       dict(head={"ref": "dev", "repo": {"full_name": "fork/AskBase"}}),
                       dict(head={"ref": "dev", "repo": None})):
            with self.subTest(change=change), self.assertRaises(ValueError):
                release.check_pr({**PR, **change}, REPO, "1.10.0")

    def test_main_push_requires_exact_merged_pr(self):
        self.assertEqual(release.merged_pr([PR], SHA), PR)
        for prs in ([], [dict(PR, merged_at=None)], [dict(PR, merge_commit_sha="b"*40)],
                    [dict(PR, base={"ref": "dev"})], [PR, PR]):
            with self.assertRaises(ValueError):
                release.merged_pr(prs, SHA)

    def test_release_event_gate(self):
        import json
        import os
        import tempfile
        from pathlib import Path

        # Exercise GitHub event parsing and real release notes without modifying local refs.
        version = Path("VERSION").read_text().strip()
        pr = dict(PR, title=f"Release v{version}", base={"ref": "main", "sha": "b"*40})
        event = {"before": "b"*40, "ref": "refs/heads/main", "pull_request": pr}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "event.json"
            path.write_text(json.dumps(event))
            with patch.dict(os.environ, GITHUB_REPOSITORY=REPO, GITHUB_SHA=SHA, GITHUB_EVENT_PATH=str(path)):
                os.environ["GITHUB_EVENT_NAME"] = "pull_request"
                with patch.object(release, "output", side_effect=[SHA, "", "", ""]):
                    release.check()
                os.environ["GITHUB_EVENT_NAME"] = "push"
                with patch.object(release, "output", side_effect=[SHA, event["before"], "[]"]):
                    with self.assertRaises(ValueError):
                        release.check()
                with patch.object(release, "output", side_effect=[
                    SHA, event["before"], json.dumps([pr]), f"v{version}", SHA, "", ""
                ]):
                    release.check()
