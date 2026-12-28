"""Independent POSIX probes. All writes, including agent homes, stay in temporary trees."""

import hashlib
import json
import os
import re
import resource
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from builds import COMMANDS
from compare import VERSIONS
from fixtures import generate, write

CASES = [
    "globstar",
    "negation",
    "nested-file",
    "case-fold",
    "classes",
    "escaped",
    "space",
    "unicode",
    "symlinks",
    "permissions-scan",
    "permissions-verify",
    "permissions-claims",
    "unreadable-folder",
    "directory-instead",
    "absent",
    "corrupt-manifest",
    "partial-manifest",
    "malformed-claim",
    "empty-lines",
    "bad-date",
    "mixed-terms",
    "same-stat",
    "delete",
    "added-file",
    "changed-note",
    "large-evidence",
    "ties",
    "special-json",
    "max-hex",
    "max-fraction",
    "no-task",
    "unsupported",
    "missing-flag",
    "codex",
    "claude",
    "cursor",
    "opencode",
    "custom",
    "force",
    "managed-skill",
    "low-fd",
    "parallel-readers",
]


def limit():
    resource.setrlimit(resource.RLIMIT_NOFILE, (48, 48))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def observe(root, name, key):
    repo = root / "repo"
    repo.mkdir()
    home = root / "home"
    home.mkdir()
    env = dict(os.environ, HOME=str(home), CODEX_HOME=str(home / "codex"))
    meta = repo / ".projnavi"
    manifest = meta / "manifest.json"
    file = repo / "src/users/group-0/0.ts"
    claims = meta / "claims.jsonl"
    records = []

    def call(argv, engine=key, *, seed_tree=False):
        try:
            p = subprocess.run(
                COMMANDS[engine] + argv,
                cwd=repo,
                env=env,
                capture_output=True,
                check=False,
                timeout=15,
                preexec_fn=limit if name == "low-fd" and not seed_tree else None,
            )
            streams = [
                s.decode(errors="replace").replace(str(root), "<tmp>") for s in (p.stdout, p.stderr)
            ]
            if "--format" in argv and p.returncode == 0:
                json.loads(streams[0])
            return [p.returncode, *streams]
        except subprocess.TimeoutExpired:
            return [-1, "", "timeout"]

    def execute(*args):
        records.append(call(list(args)))

    def seed():
        result = call(["onboard"], "optimized", seed_tree=True)
        assert result[0] == 0
        raw = manifest.read_text()
        manifest.write_text(
            raw.replace('"projnaviVersion": "0.5.1"', f'"projnaviVersion": "{VERSIONS[key]}"')
        )

    def modify_claim(**updates):
        rows = claims.read_text().splitlines()
        rows[0] = json.dumps(dict(json.loads(rows[0]), **updates))
        claims.write_text("\n".join(rows) + "\n")

    patterns = {
        "globstar": "src/**/cache/\n**/*.gen.ts\n/root.ts\n",
        "negation": "src/*\n!src/a/\nsrc/a/*\n!src/a/keep.ts\n",
        "case-fold": "SRC/*.TS\n",
        "classes": "src/[ab].ts\nsrc/[0-9].ts\n",
        "escaped": "\\#literal.ts\n\\!literal.ts\n",
        "nested-file": "tmp/\n",
    }
    if name in patterns:
        write(repo / ".gitignore", patterns[name])
        write(repo / "src/.gitignore", "keep.ts\n")
        for p in [
            "src/a/cache/c.ts",
            "src/a/keep.ts",
            "src/a/d.ts",
            "src/a.ts",
            "src/2.ts",
            "src/b.ts",
            "src/z.ts",
            "src/a/f.gen.ts",
            "root.ts",
            "src/root.ts",
            "#literal.ts",
            "!literal.ts",
            "tmp/x.ts",
            "src/keep.ts",
        ]:
            write(repo / p, p)
        execute("onboard")
    elif name in ("unicode", "space", "symlinks", "permissions-scan", "unreadable-folder"):
        paths = {
            "unicode": ["é", "z", "Ä", "中", "😀", "a", "A-z"],
            "space": ["a b", " x ", "q#", "@", "foo[0]", "it's", "a+b", "a_b"],
        }.get(name, ["ok", "other"])
        for p in paths:
            write(repo / f"src/{p}.test.ts", "x")
        if name == "symlinks":
            (repo / "src/cycle").symlink_to("..")
            (repo / "alias.ts").symlink_to("src/ok.test.ts")
            (repo / "missing.ts").symlink_to("never.ts")
        restricted = repo / ("src" if name == "unreadable-folder" else "src/ok.test.ts")
        if name in ("permissions-scan", "unreadable-folder"):
            restricted.chmod(0)
        try:
            execute("onboard")
        finally:
            if restricted.exists():
                restricted.chmod(0o755)
    elif name in ("codex", "claude", "cursor", "opencode", "custom", "force", "managed-skill"):
        write(repo / "AGENTS.md", "User rules\n")
        write(repo / "CLAUDE.md", "User memory\n")
        flags = ["--agent", name]
        if name in ("custom", "force"):
            flags = [
                "--agent-doc",
                "docs/A B.md",
                "--agent-doc",
                "LOCAL.md",
                "--skills-dir",
                "~/my skills",
            ]
            write(home / "my skills/projnavi/SKILL.md", "mine\n")
            if name == "force":
                flags += ["--force"]
        if name == "managed-skill":
            flags = ["--agent", "claude"]
        execute("init", *flags)
        if name == "managed-skill":
            p = repo / ".claude/skills/projnavi/SKILL.md"
            if p.exists():
                p.write_text(p.read_text().replace("onboard", "older"))
        execute("integrate", *flags)
        execute("integrate", *flags)
        if name in ("codex", "claude"):
            execute("integrate", *flags, "--repo-doc")
    elif name == "absent":
        execute("verify")
        execute("guide", "empty", "--format", "json")
        execute("notes", "empty")
    elif name in ("max-hex", "max-fraction", "no-task", "unsupported", "missing-flag"):
        execute(
            *{
                "max-hex": ["guide", "api", "--max-items", "0x2"],
                "max-fraction": ["guide", "api", "--max-items", "2.5"],
                "no-task": ["notes", "--strict"],
                "unsupported": ["init", "--agent", "new"],
                "missing-flag": ["integrate", "--agent-doc"],
            }[name]
        )
    else:
        generate(repo, 120 if name != "low-fd" else 400)
        if name == "large-evidence":
            write(repo / "opaque.data", "q" * (2**21))
            modify_claim(paths=["opaque.data"])
        if name == "ties":
            rows = [
                dict(json.loads(claims.read_text().splitlines()[0]), id=x)
                for x in ["z", "Z", "é", "a_b", "a.b", "a-b", "🐈", "Á"]
            ]
            claims.write_text("".join(json.dumps(r) + "\n" for r in rows))
        seed()
        if name == "corrupt-manifest":
            manifest.write_text("{bad")
        if name == "partial-manifest":
            m = json.loads(manifest.read_text())
            m["files"]["other.ts"] = {"hash": 123}
            manifest.write_text(json.dumps(m))
        if name == "malformed-claim":
            claims.write_text("42\n{}\n{bad\n")
        if name == "empty-lines":
            modify_claim(evidence=[{"path": "src/users/group-0/0.ts", "lines": []}])
        if name == "bad-date":
            modify_claim(updatedAt="December 17, 2025")
        if name == "mixed-terms":
            p = meta / "glossary.json"
            p.write_text(json.dumps({"terms": [None, {}, *json.loads(p.read_text())["terms"]]}))
        if name == "same-stat":
            st = file.stat()
            file.write_bytes(b"!" + file.read_bytes()[1:])
            os.utime(file, ns=(st.st_atime_ns, st.st_mtime_ns))
        if name == "large-evidence":
            (repo / "opaque.data").write_bytes(b"q" * (2**21 - 1) + b"!")
        if name == "changed-note":
            write(meta / "project.md", "# revised\n")
        if name in ("delete", "directory-instead"):
            file.unlink()
            if name == "directory-instead":
                file.mkdir()
        if name == "added-file":
            write(repo / "src/new.ts", "new")
        if name in ("permissions-verify", "permissions-claims"):
            p = file if name == "permissions-verify" else claims
            p.chmod(0)
            try:
                execute("verify")
                execute("guide", "users", "--strict")
            finally:
                p.chmod(0o644)
        elif name == "parallel-readers":
            with ThreadPoolExecutor(4) as pool:
                records.extend(pool.map(call, [["guide", "list users", "--format", "json"]] * 4))
        elif name in ("ties", "special-json"):
            q = "list users" if name == "ties" else 'users "ç"\n API \\path'
            for _ in range(3):
                execute("guide", q, "--format", "json")
        elif name in ("malformed-claim", "empty-lines", "bad-date", "mixed-terms"):
            execute("notes", "users", "--strict")
            execute("guide", "users", "--format", "json")
        else:
            execute("verify")
            if name in ("low-fd", "added-file"):
                execute("onboard")
    files = {}
    indexed = None
    for p in sorted(root.rglob("*")):
        if p.is_symlink():
            data = os.readlink(p).encode()
        elif p.is_file():
            data = p.read_bytes()
            if p == manifest and name != "corrupt-manifest":
                obj = json.loads(data)
                obj.pop("generatedAt")
                assert obj.pop("projnaviVersion") == VERSIONS[key]
                indexed = sorted(obj["files"])
                data = json.dumps(obj, sort_keys=True).encode()
        else:
            continue
        files[str(p.relative_to(root))] = digest(data)
    return records, files, indexed


def main():
    for name in CASES:
        row = {"case": name}
        for key in COMMANDS:
            with tempfile.TemporaryDirectory() as tmp:
                results, files, indexed = observe(Path(tmp).resolve(), name, key)
            if key == "original":
                ref, tree, inventory = results, files, indexed
            diff = [k for k in set(tree) | set(files) if tree.get(k) != files.get(k)]
            first = next((i for i, r in enumerate(results) if r != ref[i]), 0)
            row[key] = {
                "equal": results == ref and files == tree,
                "codes": [r[0] for r in results],
                "streams": [digest(json.dumps(r).encode()) for r in results],
                "different_files": sorted(diff),
                "indexed_delta": sorted(set(indexed or []) ^ set(inventory or [])),
                "preview": [s[:125] for s in results[first][1:]],
            }
            causes = [
                re.search(r"\b(EACCES|EISDIR|ENOENT|EMFILE|SyntaxError)\b", result[2])
                for result in results
            ]
            if any(causes):
                row[key]["diagnostics"] = [m.group(1) if m else None for m in causes]
            if name == "absent":
                row[key]["confidence"] = next(
                    s.strip() for s in results[1][1].splitlines() if '"score"' in s
                )
            if name in ("parallel-readers", "ties", "special-json"):
                row[key]["stable"] = all(r == results[0] for r in results)
            if name == "ties":
                row[key]["order"] = [v["claimId"] for v in json.loads(results[0][1])["evidence"]]
            if name in ("globstar", "negation", "nested-file", "case-fold", "classes", "escaped"):
                row[key]["indexed"] = indexed
        print(json.dumps(row, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
