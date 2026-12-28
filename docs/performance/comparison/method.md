# Reproducing the comparison

The [four-way study](README.md) evaluates the local Git objects below. All code runs from temporary exports. The benchmark runner and probes are separate from all four implementations.

| Build | Full Git object | Production command |
| --- | --- | --- |
| Original | `6370e27a32a5a0907e3af1335ec05a70c2b0fdda` | `pnpm build` |
| Optimized | `28e00de638bfb514150cfbefa60cc274f36fd97a` | `pnpm build` |
| Rust | `cd329ec93d1be360a7888392e74c10a23ef10519` | `cargo build --offline --release --locked` in `rust/` |
| Blood | `15fc85c35c61b76db374feea97c3e2b5e83e4b58` | `blood build --release` in `blood/` |

## Host and inputs

The measured host on December 28, 2026 was an Apple M6 with 12 logical CPUs and 32 GiB of RAM, macOS 27.3 build 26C62, arm64, C.UTF-8 environment and a normal descriptor limit of 122,880. Tools were Node 26.15.1, npm 12.2.3, pnpm 10.33.2, Python 3.15.3, Rust and Cargo 1.100.1, Blood 0.0.25 (store #e480e909) and Apple Clang 21.0.0. No CPU pinning, cache eviction, frequency lock or isolation from background tasks. Times describe this machine and session.

| Scale | Files before onboarding | Indexed | Evidence paths | Notes | Manifest bytes | Total metadata bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 107 | 71 | 5 | 4 | 14,577 | 17,668 |
| 1,000 | 1,016 | 701 | 50 | 13 | 136,952 | 165,651 |
| 10,000 | 10,106 | 7,001 | 500 | 103 | 1,376,497 | 1,667,396 |
| 100,000 | 101,006 | 70,001 | 5,000 | 1,003 | 13,930,302 | 16,904,401 |
| marifold | 766 | 680 | 122 | 21 | 170,231 | 263,290 |

Scale counts generated workload files. The [generator](../../../scripts/perf/fixtures.py) adds metadata, an ignore file and two size-boundary files. It varies directory depth, extension, ignored paths, file sizes and overlapping topics, but repeats a small number of shapes. Metadata grows with repository size. This limits attribution to file count alone. Only regular files from a Git archive of marifold HEAD `594b20198858ba5ce006c5341f3e766c04954655` were used. Uncommitted files, symlinks and submodule contents were excluded. The real run requires access to that commit. The synthetic suite has no such dependency.

## Run locally

Use a non-root POSIX account, Git, tar, ripgrep, Python 3.12+ with assertions enabled and the toolchains above on PATH. The scripts use only Python standard library modules. Use a fresh, empty temporary directory with room for build outputs and more than 100,000 files. No remote is needed once dependencies are cached. The offline builds expect pnpm's store and Cargo's registry cache to contain the locked dependencies. Populate those separately if starting on a new host. Blood ships its own standard library. All four Git objects must be locally available. Run from the project root.

```sh
set -eu
export W="$(mktemp -d)"
P=scripts/perf
R="$W/results"
mkdir "$R" "$W/report"
test "$(git -C ../marifold rev-parse HEAD)" = 594b20198858ba5ce006c5341f3e766c04954655
python3 "$P/builds.py"
cp "$W/builds.jsonl" "$R/"
python3 "$P/accept.py" > "$R/shared.jsonl"
python3 "$P/reference.py" > "$R/reference.jsonl"
python3 "$P/probes.py" > "$R/probes.jsonl"
python3 "$P/compare.py" > "$R/samples.jsonl"
python3 "$P/navigation.py" > "$R/navigation.json"
python3 "$P/summarize.py" "$R" "$W/report"
```

For synthetic timings alone, pass `100 1000 10000 100000` to `compare.py`. The summary generator expects the complete study. The original [suite](../README.md) remains usable for a custom subset. The navigation script uses a temporary local clone at the optimized commit, the compiled dist directory and a dependency link. It checks Git status before and after, reads the existing benchmark's audit files and removes machine-specific filenames from the saved result.

## What the measurements mean

- **Correctness.** `accept.py` calls the unchanged shared suite with optimized TS as the reference for the 0.5.1 ports. `reference.py` applies its cases and `run_case` checks to the two TS versions separately, then compares normalized outputs and file digests. The original reports 0.5.0. Its version response is checked literally and its seeded manifest version is adjusted to avoid measuring a forced upgrade. No source or executable is patched. Initial manifests are read back across implementations. Both paths use 100, 1,000 and the real archive.
- **Four-way timing.** `compare.py` reuses the original generator, state changes, argument lists, process meter and metadata digests. Optimized TS seeds each tree. Only scans receive restored metadata before every process. For the original scan, only the version field differs. Other commands see identical bytes. Every run including warm-ups must agree on exit status, stdout, stderr and metadata after the version handling above. On rewrites the shared digest parses the ISO timestamp, masks generatedAt and sorts object keys. Arrays remain ordered. Unchanged scans must preserve their input metadata byte for byte. Guide JSON must parse. Source integrity checks run separately in the shared suite.
- **Sampling.** Each row has one unmeasured warm-up per implementation. Seeded shuffles and cyclic rotation balance each complete group of four measured rounds. All processes run sequentially, with a new process on every invocation. Filesystem caches generally stay warm. A fresh process running `--version` includes argument parsing and output. It does not measure a cold disk. Initial onboarding restores the original authored notes without a manifest. Repeated onboarding starts from the seeded state.
- **Repetitions.** Thirty measured processes per implementation for each primary row through 10,000 files and marifold. Eleven secondary mutation cases at 1,000 use ten each. The 100,000-file stress test uses three per case because each full scan handles 70,001 indexed paths and the original takes seconds per process. This tests feasibility with low precision. P95 is nearest rank, observation 29 of 30 and the maximum for both shorter runs. Avoid tail rankings from the shorter runs.
- **Scenarios.** `guide` uses “list users” or “agent event” on marifold. `json` adds “tests and API integration” and caps Read first at three. `one`, `1%` and `30%` verify same-size edits with restored timestamps. `deleted`, `added` and `missing` verify after evidence deletion, file creation and manifest removal respectively. A scan suffix means onboarding in that state. New files are discovered on the next scan. Stale and missing guide variants exercise warnings. Expected failures count as successful comparisons only if their outputs agree.
- **Accounting.** Timing spans process creation to exit, with both streams sent to temporary files. Generation, mutation, restoration and result checks occur outside. The [raw rows](../../../scripts/perf/results/phase3/samples.jsonl) contain samples of wall milliseconds, user plus system CPU milliseconds and peak resident bytes from wait4. CPU aggregates threads and can exceed elapsed time. RSS is a per-process peak, not unique physical memory. Order strings include the warm-up first and use o, t, r and b respectively. Output hashes cover stdout, a zero byte and stderr. The version digest uses 0.5.1 after validation. Seed timestamps make metadata digests run-specific.
- **Independent probes.** `probes.py` runs fresh copies of each case with disposable HOME and CODEX_HOME, compares status, streams, path sets and content hashes against original TS, and retains short diagnostics. Absolute sandbox prefixes become `<tmp>`. Manifest timestamps and checked versions are removed and object keys sorted. File modes, empty directories and mtimes are outside that equality check. Four simultaneous readers run only in the concurrency probe. Descriptor pressure uses a child-only hard and soft limit of 48. Each call has a 15-second timeout. These are targeted differential tests without a statistically representative defect rate.
