"""Bridge the release version difference without changing either binary or the acceptance suite."""

import hashlib
import json
import shutil
import tempfile
from pathlib import Path

from builds import COMMANDS
from compare import VERSIONS
from run import cases, change, copy_real, generate, invoke, run_case, snapshot


def reference(root, size):
    real = size == "real"
    meta = root / ".projnavi"
    initial = root.parent / "initial"
    if real:
        copy_real(Path("../marifold"), root)
    else:
        generate(root, size)
        shutil.copytree(meta, initial)
    assert invoke(COMMANDS["optimized"] + ["onboard"], root)[0][0] == 0
    path = meta / "manifest.json"
    ready = root.parent / "ready"
    shutil.copytree(meta, ready)
    manifest = json.loads(path.read_bytes())
    for case, args in cases("agent event" if real else "list users", real, True):
        state = {
            "missing-guide": "missing",
            "deleted-guide": "deleted",
            "invalid-warn": "invalid",
            "non-strict": "one",
        }.get(case, case.removesuffix("-scan"))
        rows = {}
        for label in ["original", "optimized"]:
            shutil.rmtree(meta)
            shutil.copytree(initial if case == "initial" else ready, meta)
            if path.exists() and label == "original":
                path.write_bytes(
                    path.read_bytes().replace(
                        b'"projnaviVersion": "0.5.1"', b'"projnaviVersion": "0.5.0"'
                    )
                )
            with change(root, state if not real else "", manifest):
                prefix = COMMANDS[label]
                row = run_case(root, case, args, {label: prefix}, 0, 1, True)
                if case == "version":
                    version = VERSIONS[label]
                    assert row["digest"] == hashlib.sha256((version + "\n\0").encode()).hexdigest()
                    row["digest"] = "checked version"
                if args == ["onboard"]:
                    assert invoke(prefix + args, root)[0][0] == 0
                    assert snapshot(meta, case != "onboard") == row["metadata"]
                    if case == "initial":
                        reader = COMMANDS["optimized" if label == "original" else "original"]
                        assert invoke(reader + ["verify"], root)[0] == (
                            0,
                            b"All tracked projnavi data is fresh.\n",
                            b"",
                        )
                if path.exists():
                    record = json.loads(path.read_bytes())
                    assert record["projnaviVersion"] == VERSIONS[label]
                    if label == "original":
                        path.write_bytes(
                            path.read_bytes().replace(
                                b'"projnaviVersion": "0.5.0"', b'"projnaviVersion": "0.5.1"'
                            )
                        )
                row["metadata"] = snapshot(meta, args == ["onboard"] and case != "onboard")
                row.pop("samples")
                rows[label] = row
        assert rows["original"] == rows["optimized"], rows
        print(json.dumps(dict(scale=size, **rows["original"])), flush=True)


if __name__ == "__main__":
    for scale in [100, 1000, "real"]:
        with tempfile.TemporaryDirectory() as tmp:
            tree = Path(tmp) / "tree"
            tree.mkdir()
            reference(tree, scale)
