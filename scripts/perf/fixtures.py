"""Deterministic source trees. All writes are confined to a disposable working copy."""

import json
import os
import subprocess
import tarfile
from contextlib import contextmanager
from pathlib import Path


def write(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf8", newline="\n")


def generate(root: Path, size: int):
    if size < 10:
        raise ValueError("Use at least ten files")
    write(root / ".gitignore", "generated/\n")
    claims, terms = [], []
    meta = root / ".projnavi"
    write(meta / "project.md", "# Store\nUsers, search and orders.\n")
    for i in range(size):
        group = i // 100
        domain = ("users", "orders", "search")[group % 3]
        folder = ("src", "docs", "test", "lib", "generated", "dist", "src", "lib", "src", "src")[i % 10]
        ext = ("ts", "md", "test.ts", "py", "ts", "js", "js", "tsx", "ts", "ts")[i % 10]
        name = f"{folder}/{domain}/group-{group}/{i}.{ext}"
        write(root / name, f"// {domain} {i}\n" + "// data\n" * (8, 128, 1024, 32)[i % 4])
        if i % 20 == 0:
            topic = f"{domain} endpoint {i}"
            claims.append(dict(id=f"route-{i}", type="route", claim=f"GET {topic} uses {name}",
                               topics=[domain, "api"], keywords=["list", topic], paths=[name],
                               evidence=[dict(path=name, lines=[1, 3], note="Handler")],
                               confidence=0.85, source="manual", updatedAt="2026-01-01T00:00:00.000Z"))
            terms.append(dict(term=topic, aliases=[f"list {domain}"], mapsTo=[topic], topics=["api"],
                              paths=[name], notes="Route"))
        if i % 100 == 0:
            write(meta / f"modules/group-{group}.md", f"# {domain} API {group}\nList {domain} via {name}.\n")
    write(meta / "claims.jsonl", "".join(json.dumps(c) + "\n" for c in claims))
    write(meta / "glossary.json", json.dumps({"terms": terms}) + "\n")
    # Both sides start without a manifest, with identical user-authored notes.
    write(root / "src/boundary.ts", "x" * (1024 * 1024))
    write(root / "src/oversize.ts", "x" * (1024 * 1024 + 1))


def copy_real(source: Path, root: Path):
    with subprocess.Popen(["git", "-C", source, "archive", "HEAD"], stdout=subprocess.PIPE) as proc:
        with tarfile.open(fileobj=proc.stdout, mode="r|") as archive:
            for entry in archive:
                if entry.isfile():
                    archive.extract(entry, root, filter="data")
        if proc.wait():
            raise RuntimeError("git archive failed")


@contextmanager
def change(root, state, manifest):
    """Restore touched bytes and timestamps outside the measured region."""
    meta = root / ".projnavi"
    paths = sorted(manifest["files"])
    evidence = "src/users/group-0/0.ts"
    saved = {}

    def replace(path, data):
        saved[path] = (path.read_bytes(), path.stat()) if path.exists() else None
        if data is None:
            path.unlink()
        else:
            path.write_bytes(data)

    try:
        if state == "legacy":
            data = json.loads((meta / "manifest.json").read_bytes())
            data["files"][evidence]["mtimeMs"] = 1
            replace(meta / "manifest.json", json.dumps(data).encode())
        elif state == "untracked":
            data = json.loads((meta / "glossary.json").read_bytes())
            data["terms"][0]["paths"].append("src/untracked.ts")
            replace(meta / "glossary.json", json.dumps(data).encode())
        elif state == "bad-glossary":
            replace(meta / "glossary.json", b"{")
        elif state == "missing":
            replace(meta / "manifest.json", None)
        elif state == "invalid":
            replace(meta / "claims.jsonl", b"{oops\n")
        elif state == "added":
            replace(root / "src/new.ts", b"// new\n")
        elif state == "deleted":
            replace(root / evidence, None)
        elif state in ("one", "1%", "30%"):
            count = 1 if state == "one" else max(1, len(paths) * int(state[:-1]) // 100)
            for name in [evidence] + [p for p in paths if p != evidence][:count - 1]:
                path = root / name
                replace(path, b"!" + path.read_bytes()[1:])
                stat = saved[path][1]
                os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns))
        yield
    finally:
        for path, old in saved.items():
            if old is None:
                path.unlink()
            else:
                data, stat = old
                path.write_bytes(data)
                os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns))
