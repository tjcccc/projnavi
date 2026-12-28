"""Export immutable checkpoints to fresh directories and measure offline builds."""

import gzip
import json
import os
import shutil
import subprocess as sp
import time
from pathlib import Path

WORK = Path(os.environ["W"]).resolve()
REVS = {"original": "6370e27", "optimized": "28e00de", "rust": "cd329ec", "blood": "15fc85c"}
COMMANDS = {name: ["node", str(WORK / name / "dist/cli.js")] for name in list(REVS)[:2]}
COMMANDS["rust"] = [str(WORK / "rust/rust/target/release/projnavi")]
COMMANDS["blood"] = [str(WORK / "blood/blood/navi")]


def build(name, rev):
    root = WORK / name
    root.mkdir()
    sha = sp.check_output(["git", "rev-parse", rev], text=True).strip()
    with sp.Popen(["git", "archive", sha], stdout=sp.PIPE) as source:
        sp.run(["tar", "xf", "-"], cwd=root, stdin=source.stdout, check=True)
    assert source.returncode == 0
    native = name in ("rust", "blood")
    cwd = root / name if native else root
    env = os.environ.copy()
    if name == "blood":
        env["BLOOD_DB"] = str(WORK / "store")
    if not native:
        sp.run(["pnpm", "install", "--offline", "--frozen-lockfile"], cwd=root, check=True)
    args = {"rust": "cargo build --offline --release --locked", "blood": "blood build --release"}.get(
        name, "pnpm build"
    )
    entry = cwd / {"rust": "src/main.rs", "blood": "src/navi.blood"}.get(name, "src/cli.ts")
    row = {"name": name, "sha": sha, "command": args}
    for kind in ("clean", "touch", "unchanged"):
        if kind == "touch":
            entry.touch()
        start = time.perf_counter()
        sp.run(args.split(), cwd=cwd, check=True, env=env)
        row[kind] = round(time.perf_counter() - start, 4)
    exe = Path(COMMANDS[name][-1])
    row["entry_bytes"] = exe.stat().st_size
    row["version"] = sp.check_output(COMMANDS[name] + ["--version"], text=True).strip()
    if native:
        row["gzip_bytes"] = len(gzip.compress(exe.read_bytes(), mtime=0))
    else:
        packed = json.loads(
            sp.check_output(
                ["npm", "pack", "--json", "--dry-run", "--ignore-scripts", "--offline"], cwd=root
            )
        )
        row["gzip_bytes"] = (packed[0] if isinstance(packed, list) else packed["projnavi"])["size"]
        for key, folder in [("dist", root / "dist"), ("ignore", root / "node_modules/ignore")]:
            row[key + "_bytes"] = sum(p.stat().st_size for p in folder.rglob("*") if p.is_file())
        row["node_bytes"] = Path(shutil.which("node")).stat().st_size
    return row


if __name__ == "__main__":
    with (WORK / "builds.jsonl").open("x") as out:
        for key, commit in REVS.items():
            print(json.dumps(build(key, commit)), file=out, flush=True)
