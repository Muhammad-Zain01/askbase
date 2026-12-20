"""Validate release inputs before tests and again before publishing from main."""
import json
import os
import re
import subprocess
from pathlib import Path

STABLE = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)")


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def number(version):
    if not STABLE.fullmatch(version) or len(version) > 60:
        raise ValueError("VERSION must contain a stable X.Y.Z number without a v prefix.")
    return tuple(map(int, version.split(".")))


def validate(version, previous, notes, tags, changes):
    prior = [number(tag[1:]) for tag in tags if tag.startswith("v") and STABLE.fullmatch(tag[1:])]
    if number(version) <= max([number(previous or "0.0.0"), *prior]):
        raise ValueError("Choose a new VERSION greater than main and all stable release tags.")
    if not notes.strip():
        raise ValueError("Provide release notes in docs/releases/vX.Y.Z.md.")
    if previous and any(not line.startswith("A\t") for line in changes):
        raise ValueError("Released migrations are immutable. Add a new Alembic revision.")


def check_pr(pr, repo, version):
    head = pr["head"]
    if (pr["base"]["ref"] != "main" or head["ref"] != "dev"
            or (head.get("repo") or {}).get("full_name") != repo):
        raise ValueError("Only this repository's dev branch may release to main.")
    if pr["title"] != f"Release v{version}":
        raise ValueError(f"Title the release PR exactly 'Release v{version}'.")


def merged_pr(pulls, sha):
    matches = [p for p in pulls if p["base"]["ref"] == "main" and p.get("merged_at")
               and p["merge_commit_sha"] == sha]
    if len(matches) != 1:
        raise ValueError("No unique merged release PR for this exact main commit.")
    return matches[0]


def check():
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    repo = os.environ["GITHUB_REPOSITORY"]
    sha = os.environ["GITHUB_SHA"]
    version = Path("VERSION").read_text().removesuffix("\n")
    number(version)
    tag = f"v{version}"
    if output("git", "rev-parse", "HEAD") != sha:
        raise ValueError("Checkout must match the workflow commit.")
    if os.environ["GITHUB_EVENT_NAME"] == "pull_request":
        pr = event["pull_request"]
        base = pr["base"]["sha"]
        tags = output("git", "tag", "--list", "v*").splitlines()
    elif os.environ["GITHUB_EVENT_NAME"] == "push" and event["ref"] == "refs/heads/main":
        base = event["before"]
        if output("git", "rev-parse", "HEAD^1") != base:
            raise ValueError("Use a merge commit or squash merge for the release PR.")
        pr = merged_pr(json.loads(output("gh", "api", f"repos/{repo}/commits/{sha}/pulls")), sha)
        # A retry may already own this exact tag. Never move an existing tag.
        tags = output("git", "tag", "--list", "v*").splitlines()
        if tag in tags and output("git", "rev-parse", f"refs/tags/{tag}^{{commit}}") == sha:
            tags.remove(tag)
    else:
        raise ValueError("Expected a release PR or merge to main.")
    check_pr(pr, repo, version)
    previous = None
    if output("git", "ls-tree", "--name-only", base, "--", "VERSION"):
        previous = output("git", "show", f"{base}:VERSION")
        number(previous)
    changes = output("git", "diff", "--no-renames", "--name-status", base, sha,
                     "--", "backend/migrations/versions").splitlines()
    notes = Path(f"docs/releases/{tag}.md").read_text()
    validate(version, previous, notes, tags, changes)
    print(f"Validated {tag} for {sha}")
    return version, notes


if __name__ == "__main__":
    check()
