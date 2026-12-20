"""Workflow wiring checks with the project's existing PyYAML dependency."""
from pathlib import Path
import unittest

import yaml


class WorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = yaml.safe_load(Path(".github/workflows/release.yml").read_text())

    def test_only_main_can_publish(self):
        self.assertEqual(self.workflow["on"]["push"]["branches"], ["dev", "main"])
        self.assertEqual(self.workflow["on"]["pull_request"]["branches"], ["dev", "main"])
        self.assertNotIn("write", self.workflow["permissions"].values())
        jobs = self.workflow["jobs"]
        self.assertEqual([key for key, job in jobs.items() if "write" in job.get("permissions", {}).values()],
                         ["publish"])
        self.assertEqual(jobs["checks"]["needs"], "policy")
        self.assertEqual(jobs["publish"]["needs"], "checks")
        self.assertIn("github.event_name == 'push' && github.ref == 'refs/heads/main'", jobs["publish"]["if"])
        self.assertFalse(jobs["publish"]["concurrency"]["cancel-in-progress"])

    def test_tests_and_smoke_precede_publication(self):
        jobs = self.workflow["jobs"]
        steps = "\n".join(s.get("run", "") for s in jobs["checks"]["steps"])
        for required in ("pytest", "typecheck", "lint", "npm test", "npm run build", "ci-browser.sh", "ci-image.sh"):
            self.assertIn(required, steps)
        publish = "\n".join(s.get("run", "") for s in jobs["publish"]["steps"])
        self.assertLess(publish.index("ci-image.sh"), publish.index("publish.py"))
        for job in jobs.values():
            for step in job["steps"]:
                if step.get("uses", "").startswith("actions/checkout@"):
                    self.assertFalse(step["with"]["persist-credentials"])


class ImageSmokeTests(unittest.TestCase):
    def test_image_smoke_publishes_only_the_checked_image_and_always_tears_down(self):
        import os
        import subprocess
        import tempfile

        for fail in ("0", "1"):
            with self.subTest(fail=fail), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                docker = root / "docker"
                docker.write_text("""#!/bin/sh
echo "$*" >> "$RUNNER_TEMP/calls"
if [ "$2" = up ] && [ "$FAIL" = 1 ]; then exit 1; fi
""")
                docker.chmod(0o700)
                curl = root / "curl"
                curl.write_text("""#!/bin/sh
echo '{"setup_required":true}'
""")
                curl.chmod(0o700)
                env = dict(PATH=f"{directory}:{os.environ['PATH']}", RUNNER_TEMP=directory,
                           GITHUB_ACTIONS="true", RUNNER_ENVIRONMENT="github-hosted",
                           GITHUB_ENV=str(root / "env"), GITHUB_REPOSITORY="owner/repo",
                           GITHUB_SERVER_URL="https://github.com", GITHUB_SHA="a" * 40,
                           GITHUB_RUN_ID="13", GITHUB_RUN_ATTEMPT="1",
                           ASKBASE_DB_PASSWORD="unused", FAIL=fail)
                result = subprocess.run(["bash", "deploy/ci-image.sh"], env=env, capture_output=True, text=True)
                self.assertEqual(result.returncode, int(fail), result.stderr)
                calls = (root / "calls").read_text().splitlines()
                self.assertIn("--tag askbaseci13x1-app", calls[0])
                self.assertEqual(calls[-1], "compose down --volumes --timeout 30")
                work, = root.glob("askbase.*")
                self.assertTrue((work / "deploy/postgres-init.sql").stat().st_mode & 0o004)
                self.assertFalse((work / ".env").stat().st_mode & 0o077)
                if fail == "1":
                    self.assertFalse((root / "env").exists())
                else:
                    self.assertEqual((root / "env").read_text(), "TESTED_IMAGE=askbaseci13x1-app\n")
                    self.assertEqual(sum("up -d --no-build --wait" in call for call in calls), 2)
