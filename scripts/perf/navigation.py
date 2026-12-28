"""Replay the fixed product benchmark at the optimized checkpoint, outside the live project."""

import json
import shutil
import subprocess as sp
import tempfile
from pathlib import Path

from builds import REVS, WORK

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp) / "product"
    sp.run(
        ["git", "clone", "--local", "--no-hardlinks", "--no-checkout", "--quiet", ".", root], check=True
    )
    sp.run(["git", "checkout", "--quiet", "--detach", REVS["optimized"]], cwd=root, check=True)
    shutil.copytree(WORK / "optimized/dist", root / "dist")
    (root / "node_modules").mkdir()
    (root / "node_modules/ignore").symlink_to(
        WORK / "optimized/node_modules/ignore", target_is_directory=True
    )

    def run(*args):
        return sp.check_output(args, cwd=root, text=True)

    assert not run("git", "status", "--porcelain")
    assert run("node", "dist/cli.js", "verify").startswith("All tracked")
    data = json.loads(run("node", "scripts/compare-guide.mjs", "--json"))
    for result in data["results"]:
        audit = Path(result.pop("outputFile")).read_text()
        assert "ERROR:" not in audit
    brief = json.loads(run("node", "dist/cli.js", "guide", data["task"], "--format", "json"))
    for field in ["readFirst", "suggestedTests", "staleDataWarnings", "warnings"]:
        data[field] = brief[field]
    assert not run("git", "status", "--porcelain")
    print(json.dumps(data, indent=2))
