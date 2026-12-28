"""External CLI benchmark and differential contract test. Requires Python 3.12+."""

import argparse
import hashlib
import json
import math
import os
import platform
import shlex
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

from fixtures import change, copy_real, generate


def invoke(command, root):
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        start = time.perf_counter_ns()
        with subprocess.Popen(command, cwd=root, stdout=out, stderr=err) as proc:
            cpu = rss = None
            if hasattr(os, "wait4"):
                _, status, usage = os.wait4(proc.pid, 0)
                proc.returncode = os.waitstatus_to_exitcode(status)
                cpu = round((usage.ru_utime + usage.ru_stime) * 1000, 3)
                if sys.platform in ("darwin", "linux"):
                    rss = usage.ru_maxrss * (1 if sys.platform == "darwin" else 1024)
            else:
                proc.wait()
            wall = round((time.perf_counter_ns() - start) / 1e6, 3)
        out.seek(0)
        err.seek(0)
        return (proc.returncode, out.read(), err.read()), [wall, cpu, rss]


def snapshot(meta, normalize=False, *, sources=False):
    digest = hashlib.sha256()
    for path in sorted(meta.rglob("*")):
        if sources and path.relative_to(meta).parts[0] == ".projnavi":
            continue
        if path.is_symlink():
            raise AssertionError(f"Unexpected symlink: {path.relative_to(meta)}")
        if path.is_file():
            data = path.read_bytes()
            if normalize and path == meta / "manifest.json":
                obj = json.loads(data)
                try:
                    stamp = datetime.fromisoformat(obj["generatedAt"])
                except (KeyError, TypeError, ValueError) as error:
                    raise AssertionError("Expected an ISO 8601 generatedAt in manifest.json") from error
                if stamp.tzinfo is None:
                    raise AssertionError("Manifest timestamp must include a time zone")
                obj["generatedAt"] = "<time>"
                data = json.dumps(obj, sort_keys=True).encode()
            digest.update(json.dumps([path.relative_to(meta).as_posix(), len(data)]).encode())
            digest.update(data)
    return digest.hexdigest()


def cases(query, real, full):
    yield "version", ["--version"]
    yield "onboard", ["onboard"]
    yield "guide", ["guide", query]
    yield "json", ["guide", query + " tests and API integration", "--format", "json", "--max-items", "3"]
    yield "verify", ["verify"]
    yield "notes", ["notes", query]
    if real:
        return
    yield "initial", ["onboard"]
    if not full:
        return
    yield "help", ["--help"]
    yield "legacy", ["verify"]
    yield "untracked", ["verify"]
    yield "bad-glossary", ["notes", query, "--strict"]
    yield "miss", ["guide", "zzunmatched"]
    yield "unknown", ["unknown-command"]
    yield "usage", ["guide", query, "--max-items", "0"]
    yield "non-strict", ["verify", "--non-strict"]
    yield "deleted-guide", ["guide", query, "--format", "json"]
    yield "invalid-warn", ["guide", query]
    yield "invalid", ["guide", query, "--strict"]
    yield "missing-guide", ["guide", query]
    for state in ["one", "1%", "30%", "deleted", "added", "missing"]:
        yield state, ["verify"]
        yield state + "-scan", ["onboard"]


def run_case(root, state, argv, implementations, warmup, repeat, check):
    meta = root / ".projnavi"
    saved = root.parent / "saved"
    scan = argv == ["onboard"]
    if scan:
        shutil.copytree(meta, saved)
    before = snapshot(meta)
    sources = snapshot(root, sources=True) if check else None
    expected = None
    results = {key: [] for key in implementations}
    for i in range(-warmup, repeat):
        order = list(implementations.items())
        if i >= 0 and i % 2:
            order.reverse()
        for label, prefix in order:
            if scan:
                shutil.rmtree(meta)
                shutil.copytree(saved, meta)
            output, sample = invoke(prefix + argv, root)
            code, stdout, stderr = output
            if code < 0 or code > 2:
                raise RuntimeError((state, label, code, stderr[:200]))
            failures = {"untracked", "bad-glossary", "one", "deleted", "1%", "30%", "usage", "invalid", "missing"}
            expected_code = 2 if state == "unknown" else int(state in failures)
            if code != expected_code:
                raise RuntimeError((state, label, code, expected_code, stderr[:200]))
            if "--format" in argv:
                json.loads(stdout)
            if state in {"one", "deleted"} and (code != 1 or b"route-0" not in stderr):
                raise AssertionError("Expected stale evidence")
            after = snapshot(meta, scan and state != "onboard")
            if (not scan or state == "onboard") and before != after:
                raise AssertionError(f"{label} mutated metadata during {state}")
            if check and state == "initial":
                # A port must consume its own manifest and produce one the reference accepts.
                stable = snapshot(meta)
                for reader in (prefix, next(iter(implementations.values()))):
                    verified, _ = invoke(reader + ["verify"], root)
                    if verified != (0, b"All tracked projnavi data is fresh.\n", b"") or snapshot(meta) != stable:
                        raise AssertionError(f"Cannot verify {label} manifest with {reader}")
            if check and sources != snapshot(root, sources=True):
                raise AssertionError(f"{label} mutated repository files during {state}")
            actual = (*output, after)
            if expected is None:
                expected = actual
            if expected != actual:
                fields = ("status", "stdout", "stderr", "metadata")
                differences = [key for key, a, b in zip(fields, expected, actual) if a != b]
                raise AssertionError(f"{label} differs in {state}: {', '.join(differences)}")
            if i >= 0:
                results[label].append(sample)
    if scan:
        shutil.rmtree(meta)
        saved.rename(meta)
    return dict(case=state, argv=argv, exit=code, stdout=len(stdout), stderr=len(stderr),
                digest=hashlib.sha256(stdout + b"\0" + stderr).hexdigest(), metadata=after, samples=results)


def suite(options, commands, size, root):
    real = options.repo is not None
    if real:
        copy_real(options.repo, root)
    else:
        generate(root, size)
    total = sum(p.is_file() for p in root.rglob("*"))
    meta = root / ".projnavi"
    initial = root.parent / "initial"
    if not real:
        shutil.copytree(meta, initial)
    output, _ = invoke(next(iter(commands.values())) + ["onboard"], root)
    if output[0]:
        raise RuntimeError(output[2][:200])
    manifest = json.loads((meta / "manifest.json").read_bytes())
    info = dict(scale=size, files=total, indexed=len(manifest["files"]), evidence=len(manifest["evidence"]),
                notes=len(manifest["notes"]), metadata_bytes=sum(p.stat().st_size for p in meta.rglob("*") if p.is_file()),
                manifest_bytes=(meta / "manifest.json").stat().st_size)
    print(info, file=sys.stderr)
    for state, argv in cases(options.query, real, options.full):
        if options.only and state not in options.only.split(","):
            continue
        if state == "initial":
            meta.rename(root.parent / "ready")
            initial.rename(meta)
        mutation = {
            "non-strict": "one",
            "deleted-guide": "deleted",
            "missing-guide": "missing",
            "invalid-warn": "invalid",
        }.get(state, state.removesuffix("-scan"))
        with change(root, mutation if not real else "", manifest):
            row = run_case(root, state, argv, commands, options.warmup, options.repeat, options.check)
        if state == "initial":
            meta.rename(initial)
            (root.parent / "ready").rename(meta)
        print(json.dumps({**info, **row}, separators=(",", ":")), flush=True)
        print(size, state, *(f"{k} {summary(v)}" for k, v in row["samples"].items()), file=sys.stderr)


def summary(values):
    times = sorted(v[0] for v in values)
    return f"{statistics.median(times):.2f}/{times[math.ceil(.95 * len(times)) - 1]:.2f}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", action="append", required=True, help="name=executable [args], absolute file paths")
    parser.add_argument("--sizes", default="100,1000,10000")
    parser.add_argument("--repo", type=Path)
    parser.add_argument("--query", default="list users")
    parser.add_argument("--repeat", type=int, default=21)
    parser.add_argument("--warmup", type=int, default=1)
    parser.add_argument("--only")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--check", action="store_true", help="Run all contract cases once against a reference")
    args = parser.parse_args()
    commands = {}
    for spec in args.cli:
        label, _, command = spec.partition("=")
        try:
            prefix = shlex.split(command)
        except ValueError as error:
            parser.error(str(error))
        if not label or not prefix or label in commands:
            parser.error("Each --cli needs a unique label and command, e.g. ts=node /path/to/cli.js")
        commands[label] = prefix
    if args.check:
        if len(commands) < 2:
            parser.error("--check requires at least two implementations")
        args.full, args.repeat, args.warmup = True, 1, 0
    if args.repeat < 1 or args.warmup < 0:
        parser.error("Use a positive repeat count and nonnegative warm-up count")
    print(platform.platform(), sys.version.split()[0], file=sys.stderr)
    selected = {name for name, _ in cases(args.query, bool(args.repo), args.full)}
    if args.only and not set(args.only.split(",")).issubset(selected):
        parser.error("Unknown or unavailable case for this suite")
    for size in (["real"] if args.repo else map(int, args.sizes.split(","))):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder) / "tree"
            root.mkdir()
            suite(args, commands, size, root)


if __name__ == "__main__":
    main()
