# Runtime benchmark

See the [final four-way evaluation](comparison/README.md) for the production recommendation, independent checks and reproduction steps.

See the [investigation](report.md) and [CLI comparison contract](contract.md). This measures a single CLI invocation. Use [the context benchmark](../benchmark-plan.md) for agent exploration cost.

## Reproduce

Run from the project root with Git, Node.js, pnpm and Python 3.12+ (standard library only). Python is only a test driver. Use the same Node executable for both TypeScript builds. The recorded runs used 0.5.0 on both sides. For the 0.5.1 checkpoint, the commands align only the two version strings in the temporary reference copy so version output and manifest comparisons remain exact. The commands below use a POSIX shell and keep the original sources and outputs outside the project so Vitest and repository scans cannot discover them.

```bash
pnpm install --frozen-lockfile
pnpm build
work=$(mktemp -d)
mkdir "$work/base"
git archive 6370e27a32a5a0907e3af1335ec05a70c2b0fdda | tar -x -C "$work/base"
python3 - "$work/base" <<'PYTHON'
from pathlib import Path
import sys

for name in ("package.json", "src/core/manifest.ts"):
    path = Path(sys.argv[1]) / name
    path.write_text(path.read_text().replace("0.5.0", "0.5.1"))
PYTHON
(cd "$work/base" && pnpm install --frozen-lockfile && pnpm build)
compare_cli() {
  python3 scripts/perf/run.py \
    --cli "base=node '$work/base/dist/cli.js'" \
    --cli "ts=node '$PWD/dist/cli.js'" "$@"
}
compare_cli --check --sizes 100 > "$work/contracts.jsonl"
compare_cli --sizes 100,10000 > "$work/samples.jsonl"
compare_cli --sizes 1000 --full >> "$work/samples.jsonl"
python3 scripts/perf/report.py < "$work/samples.jsonl"
```

Optional runs use a trusted local Git repository or a larger synthetic tree. The recorded real run used marifold HEAD `594b20198858ba5ce006c5341f3e766c04954655`. Verify the revision using `git -C ../marifold rev-parse HEAD`. Each CLI works on an extracted archive of committed regular files. Uncommitted files, submodule contents, symlinks and the original working tree are excluded. Use only trusted metadata and commands. A temporary working directory does not sandbox the executable.

```bash
compare_cli --repo ../marifold --query "agent event" > "$work/real.jsonl"
compare_cli --sizes 100000 --only guide,verify --repeat 3 > "$work/stress.jsonl"
python3 scripts/perf/report.py < scripts/perf/results/samples.jsonl
```

For CPU profiles create an output directory outside the repo and pass a separate prefix such as `--cli "base=node --cpu-prof --cpu-prof-interval=100 --cpu-prof-dir='$work' '$work/base/dist/cli.js'"` with `--sizes 10000 --only onboard,guide,verify,notes --repeat 1 --warmup 0`. Discard the untimed setup onboard profile. Keep instrumented runs separate from performance comparisons.

## Comparing ports

Keep the driver and fixtures pinned to a common baseline commit. Build each candidate separately in release mode. Repeat `--cli "label='/absolute/path/to/program' extra-arguments"` for any number of candidates. Prefixes use shell-style quoting parsed with Python shlex and execute without a shell. The driver appends the same CLI arguments for every implementation. Invoke the binary directly so build tools and launchers do not enter the measurement. Start with `--check --sizes 100,1000` using the original as the first implementation. For performance prefer pairs with optimized TypeScript as the first implementation.

Run from the baseline worktree after building the TypeScript CLI. Set `PORT` to the absolute path of a candidate executable that implements the 0.5.1 CLI. The candidate needs no Node.js bindings. Both programs receive identical argument arrays and a temporary repository as their working directory. The first implementation seeds the manifest and supplies expected output.

```bash
work=$(mktemp -d)
python3 scripts/perf/run.py --check --sizes 100,1000 \
  --cli "ts='$PWD/dist/cli.js'" --cli "candidate='${PORT:?set PORT}'"
python3 scripts/perf/run.py --sizes 100,1000,10000 \
  --cli "ts='$PWD/dist/cli.js'" --cli "candidate='${PORT:?set PORT}'" > "$work/port.jsonl"
python3 scripts/perf/report.py < "$work/port.jsonl"
```

## Workloads

- Synthetic counts describe generated workload files. Each hundred includes TypeScript, TSX, JS, tests, Markdown, Python, a gitignored generated directory and hard-ignored dist files. Two extra files exercise exactly 1 MiB and one byte above. Every 20 files add one claim, evidence path and glossary term. Every 100 add a module note. Overlapping domains exercise tie breaks. The driver generates the tree in a temporary directory and removes it on normal exit.
- The first CLI seeds a shared onboarded snapshot. `initial` restores the original authored metadata without a manifest or example notes. `onboard` starts from the unchanged seeded state. Other default rows exercise version, a short text query, a longer JSON query capped at three, verification and note search. Real repositories use the six steady-state cases.
- `--full` adds help, legacy mtime fields, an untracked glossary reference, strict malformed glossary handling, misses, unknown commands, invalid limits, strict and permissive malformed claims, deleted evidence, missing manifests, non-strict verification and changes to one file, 1% or 30% of indexed files (rounded down, minimum one). Edits replace the first byte and restore timestamps. Each set starts with route-0 and continues in path order. Added files are unreferenced. Plain mutation names run verify, and `-scan` runs onboard. Use `--only` with comma-separated case names to isolate workloads.
- `--check` runs the full applicable cases once, without warm-up. A mismatch fails the run. The driver compares output bytes on both streams, status and metadata file names and contents. It also parses guide JSON. New or regenerated manifests ignore only the value of `generatedAt` and JSON object serialization (spacing and key order). Array order matters. Repeated unchanged onboard and read-only commands must preserve the exact metadata bytes. The generated timestamp must exist and include a time zone. No stdout or stderr normalization is allowed. In check mode only, the driver hashes source files before and after each case and asks both the writer and reference to verify newly generated manifests. The expanded suite has 31 synthetic cases per size. The original timing matrix predates the four extra cases.

## Measurements

Each command starts a fresh process. The default is one discarded warm-up per implementation and case, then 21 measured runs per implementation with order reversed on odd iterations. Fixture changes and restoration, metadata checks and output analysis are outside the clock. Wall time covers process creation through exit, including writing stdout and stderr to temporary files. Filesystem caches are uncontrolled and generally warm. There is no cold-cache claim.

JSONL stores one row per case. Each label maps to ordered samples of `[wall ms, user + system CPU ms, peak RSS bytes]`. CPU and RSS use child wait4 accounting where available, with RSS units converted on Linux and macOS. Unsupported values are null. Output sizes are bytes. The output digest covers stdout, a zero byte and stderr. The metadata digest covers sorted paths and content, including the shared timestamp on unchanged cases, so compare within a run. File counts are before setup. Metadata and index counts describe the seeded snapshot.

The report uses medians, nearest-rank wall P95 and reference median divided by candidate median. With 21 observations P95 is the second slowest. Treat tails as descriptive. With three observations it is simply the maximum. Repeat independent sessions before setting thresholds.
