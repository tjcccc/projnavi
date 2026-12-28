"""Four-way comparison using the shared generator, scenarios and process meter."""

import hashlib
import json
import random
import shutil
import sys
import tempfile
from pathlib import Path

from builds import COMMANDS
from fixtures import change, copy_real, generate
from run import cases, invoke, snapshot

SEED = 7163
VERSIONS = {key: ("0.5.0" if key == "original" else "0.5.1") for key in COMMANDS}


def measure(root, info, case, args, n):
    meta = root / ".projnavi"
    path = meta / "manifest.json"
    scan = args == ["onboard"]
    saved = root.parent / "saved"
    if scan:
        shutil.copytree(meta, saved)
    baseline = snapshot(meta)
    rng = random.Random(f"{SEED}-{info['scale']}-{case}")
    samples = {key: [] for key in COMMANDS}
    first = None
    orders = []
    for i in range(-1, n):
        if i < 0 or i % 4 == 0:
            keys = list(COMMANDS)
            rng.shuffle(keys)
        else:
            keys = keys[1:] + keys[:1]
        orders.append("".join(k[0] if k != "optimized" else "t" for k in keys))
        for key in keys:
            version = VERSIONS[key]
            if scan:
                shutil.rmtree(meta)
                shutil.copytree(saved, meta)
                if key == "original" and path.exists():
                    old = path.read_bytes()
                    field = b'"projnaviVersion": "0.5.1"'
                    assert old.count(field) == 1
                    path.write_bytes(old.replace(field, b'"projnaviVersion": "0.5.0"'))
                before = snapshot(meta)
            (code, out, err), sample = invoke(COMMANDS[key] + args, root)
            assert code == int(case in ("one", "1%", "30%", "deleted", "missing")), (
                key,
                case,
                code,
                err[:100],
            )
            if case == "version":
                assert out == (version + "\n").encode()
                out = b"0.5.1\n"
            if "--format" in args:
                json.loads(out)
            if scan:
                body = path.read_bytes()
                assert json.loads(body)["projnaviVersion"] == version
                if case == "onboard":
                    assert snapshot(meta) == before
                if key == "original":
                    path.write_bytes(
                        body.replace(b'"projnaviVersion": "0.5.0"', b'"projnaviVersion": "0.5.1"')
                    )
                after = snapshot(meta, case != "onboard")
            else:
                after = snapshot(meta)
                assert after == baseline
            record = (code, out, err, after)
            if first is None:
                first = record
            assert record == first, (
                key,
                case,
                i,
                [a for a, b, c in zip(["exit", "stdout", "stderr", "metadata"], first, record) if b != c],
            )
            if i >= 0:
                samples[key].append(sample)
    if scan:
        shutil.rmtree(meta)
        saved.rename(meta)
    return dict(
        **info,
        case=case,
        argv=args,
        exit=code,
        stdout=len(out),
        stderr=len(err),
        digest=hashlib.sha256(out + b"\0" + err).hexdigest(),
        metadata=after,
        order=orders,
        samples=samples,
    )


def suite(root, size):
    real = size == "real"
    meta = root / ".projnavi"
    initial = root.parent / "initial"
    if real:
        copy_real(Path("../marifold"), root)
    else:
        generate(root, size)
        shutil.copytree(meta, initial)
    total = sum(p.is_file() for p in root.rglob("*"))
    result, _ = invoke(COMMANDS["optimized"] + ["onboard"], root)
    assert result[0] == 0
    path = meta / "manifest.json"
    manifest = json.loads(path.read_bytes())
    info = {
        "scale": size,
        "files": total,
        "indexed": len(manifest["files"]),
        "evidence": len(manifest["evidence"]),
        "notes": len(manifest["notes"]),
        "metadata_bytes": sum(p.stat().st_size for p in meta.rglob("*") if p.is_file()),
        "manifest_bytes": path.stat().st_size,
    }
    print(info, file=sys.stderr)
    for case, args in cases("agent event" if real else "list users", real, size == 1000):
        primary = case in ("version", "guide", "json", "verify", "notes", "onboard", "initial")
        if not primary and case not in (
            "one",
            "one-scan",
            "1%",
            "30%",
            "added",
            "added-scan",
            "deleted",
            "deleted-scan",
            "missing",
            "missing-guide",
            "deleted-guide",
        ):
            continue
        n = 3 if size == 100000 else (30 if primary else 10)
        if case == "initial":
            meta.rename(root.parent / "ready")
            initial.rename(meta)
        state = {"missing-guide": "missing", "deleted-guide": "deleted"}.get(
            case, case.removesuffix("-scan")
        )
        with change(root, state if not real else "", manifest):
            row = measure(root, info, case, args, n)
        if case == "initial":
            meta.rename(initial)
            (root.parent / "ready").rename(meta)
        print(json.dumps(row, separators=(",", ":")), flush=True)
        print(size, case, n, file=sys.stderr)


if __name__ == "__main__":
    for arg in sys.argv[1:] or ["100", "1000", "real", "10000", "100000"]:
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "tree"
            folder.mkdir()
            suite(folder, arg if arg == "real" else int(arg))
