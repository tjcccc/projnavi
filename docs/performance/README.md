# CLI performance and compatibility checks

Use Python 3.12+ and a built TypeScript CLI. The [behavioral contract](contract.md) defines expected results. For the separate navigation benchmark, see the [context benchmark plan](../benchmark-plan.md).

Run from the repository root. Use matching version strings so version output and manifest comparisons stay exact. Set `PORT` to the absolute path of a trusted candidate executable. The first CLI seeds the manifest and supplies expected output. Each invocation runs in a disposable fixture directory.

```bash
pnpm install --frozen-lockfile
pnpm build
work=$(mktemp -d)
compare_cli() {
  python3 scripts/perf/run.py --cli "ts=node '$PWD/dist/cli.js'" --cli "candidate='${PORT:?set PORT}'" "$@"
}
compare_cli --check --sizes 100,1000
compare_cli --sizes 100,1000,10000 > "$work/samples.jsonl"
python3 scripts/perf/report.py < "$work/samples.jsonl"
```

- Use `--check` before timing. It compares both streams, status, metadata and source integrity, then cross-checks fresh manifests. Version and output differences fail the comparison.
- Use `--full` for mutation cases or `--only guide,verify` to narrow the run. Use `--warmup` and `--repeat` to control sampling. Each invocation starts a new process. Filesystem caches are uncontrolled.
- Replace `--sizes` with `--repo /path/to/repo --query "task"` to use an archive of committed regular files. No edits are made to the source checkout. Use trusted executables and metadata. The temporary directory provides no sandbox.

The language comparison reports and historical reproduction steps are archived in jack-docs under `projects/projnavi/`.
