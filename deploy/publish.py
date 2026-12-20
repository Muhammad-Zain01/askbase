"""Publish a verified main build. Only called by the serialized release job."""
import json
import os
import re
import subprocess

from release import check, output


def api(endpoint, **fields):
    command = ["gh", "api", endpoint]
    if fields:
        command.extend(["--method", "POST", "--input", "-"])
    result = subprocess.run(command, text=True, capture_output=True,
                            input=json.dumps(fields) if fields else None)
    if result.returncode:
        if not fields and "HTTP 404" in result.stderr and "/tags/" in endpoint:
            return None
        raise RuntimeError(f"GitHub request failed for {endpoint}. Check token permissions and release state.")
    return json.loads(result.stdout)


def pull(address):
    result = subprocess.run(["docker", "pull", address], capture_output=True, text=True)
    if result.returncode == 0:
        return True
    # Authentication failures and network errors must not be treated as unused tags.
    error = result.stderr.lower().strip()
    if "manifest unknown" in error or "name unknown" in error or error.endswith(f"{address}: not found"):
        return False
    raise RuntimeError(f"Could not verify {address} in GHCR. Check package access and connectivity.")


def publish(repo, sha, version, notes, tested):
    tag = f"v{version}"
    image = f"ghcr.io/{repo.lower()}"
    address = f"{image}:{version}"
    root = f"repos/{repo}"

    def require_current():
        if api(f"{root}/git/ref/heads/main")["object"]["sha"] != sha:
            raise ValueError("main has advanced. Refusing to release a superseded build.")

    require_current()
    ref = api(f"{root}/git/ref/tags/{tag}")
    if ref and ref["object"]["sha"] != sha:
        raise ValueError("This Git tag already belongs to a different commit.")
    existing = api(f"{root}/releases/tags/{tag}")
    if not pull(address):
        if existing or ref:
            raise ValueError("An existing release tag has no corresponding image. Investigate before retrying.")
        output("docker", "tag", tested, address)
        output("docker", "push", address)
        if not pull(address):
            raise RuntimeError("Published image could not be retrieved.")

    # Resume a failed run only with its original stable image, even if a rebuild differs.
    info, = json.loads(output("docker", "image", "inspect", address))
    labels = info["Config"]["Labels"] or {}
    if (labels.get("org.opencontainers.image.revision") != sha
            or labels.get("org.opencontainers.image.version") != version
            or labels.get("org.opencontainers.image.source") != f"https://github.com/{repo}"):
        raise ValueError("Image does not match this release. Refusing to overwrite it.")
    digest, = [item for item in info["RepoDigests"] if re.fullmatch(re.escape(image) + "@sha256:[0-9a-f]{64}", item)]
    body = f"{notes.strip()}\n\n## Docker image (Linux AMD64)\n\n`{address}`\n\nPinned image `{digest}`"
    require_current()
    if existing:
        if (not ref or existing.get("draft") or existing.get("prerelease")
                or existing["body"].replace("\r\n", "\n") != body):
            raise ValueError("Existing release differs. Review it manually.")
    else:
        if not ref:
            api(f"{root}/git/refs", ref=f"refs/tags/{tag}", sha=sha)
        api(f"{root}/releases", tag_name=tag, target_commitish=sha, name=f"AskBase {tag}",
            body=body, draft=False, prerelease=False, make_latest="true")
    require_current()
    output("docker", "tag", address, f"{image}:latest")
    output("docker", "push", f"{image}:latest")
    print(f"Published {tag} from {sha} with {digest}")


def main():
    if (os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("GITHUB_REF") != "refs/heads/main"
            or os.getenv("GITHUB_EVENT_NAME") != "push"):
        raise SystemExit("Only the main release job can publish.")
    version, notes = check()
    subprocess.run(["docker", "login", "ghcr.io", "--username", os.environ["GITHUB_ACTOR"], "--password-stdin"],
                   input=os.environ["GH_TOKEN"], text=True, check=True)
    try:
        publish(os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_SHA"], version, notes, os.environ["TESTED_IMAGE"])
    finally:
        subprocess.run(["docker", "logout", "ghcr.io"], check=True)


if __name__ == "__main__":
    main()
