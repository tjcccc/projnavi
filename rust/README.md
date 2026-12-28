# Rust CLI experiment

This standalone executable implements the projnavi 0.5.1 command surface. The common baseline is `28e00de638bfb514150cfbefa60cc274f36fd97a`. Run from the repository root.

```sh
cargo build --release --locked --manifest-path rust/Cargo.toml
rust/target/release/projnavi --help
rust/target/release/projnavi guide "guide ranking"
pnpm install --frozen-lockfile
pnpm build
compare_rust() {
  python3 scripts/perf/run.py --cli "ts=node '$PWD/dist/cli.js'" --cli "rust='$PWD/rust/target/release/projnavi'" "$@"
}
compare_rust --check --sizes 100,1000
compare_rust --repeat 7 --sizes 100,1000,10000
compare_rust --repeat 7 --repo ../marifold --query "agent event"
python3 scripts/perf/report.py < rust/samples.jsonl
```

## Design

- Rust 1.100.1, Cargo 1.100.1, aarch64-apple-darwin, default Cargo release profile. Direct dependencies are chrono 0.4.46, icu_collator 2.4.1, ignore 0.4.35, rayon 1.12.0, serde_json 1.0.157 and sha2 0.10.9. Cargo.lock pins the graph.
- The process runs without Node or Python. The asset directory holds static 0.5.1 help and agent templates taken from the local reference. They are compiled into the binary to preserve exact policy text.
- Directory discovery uses the root gitignore matcher. Rayon processes a sorted work list with up to eight workers. Each hashes a file in 32 KiB chunks. Indexed collection preserves reporting order. Verification hashes actual bytes and merges evidence and glossary targets. No persistent state beyond the reference metadata.
- The ranking engine uses field definitions for weights and reasons. ICU collation and insertion-ordered JSON matter for protocol compatibility. The initial matcher incorrectly passed file status for directories, which admitted ignored descendants. The unchanged-onboard check caught the mistake.
- Exact compatibility is established only for executed cases. Filesystem error strings, malformed or legacy metadata outside the fixtures, permissive JavaScript dates, unusual globs, locale-dependent ties and non-UTF-8 paths warrant additional platform tests. This build was tested on macOS only.

## Validation

The shared driver is the acceptance suite. All 62 synthetic checks at 100 and 1,000 files passed. Additional disposable-home comparisons covered init and integrate with no options, generic paths, Codex, Claude, Cursor and OpenCode, including repeats and subsequent onboard and verify. Cargo fmt and Clippy with warnings denied passed. No separate Rust unit suite was added.

The preliminary run used Node 26.15.1, Python 3.15.3 and seven measured processes per implementation after a warm-up. See [raw samples](samples.jsonl). Seven observations provide exploratory medians only. The tail statistic is the maximum. Results on other machines and filesystem cache states may differ.

Additional compatibility checks passed on the 10,000-file subset and the marifold archive with the query above. Median guide latency fell from 130.37 to 55.07 ms at 10,000 files and from 42.02 to 9.56 ms on marifold. Large-tree verify fell from 123.43 to 52.02 ms with similar CPU time. The recorded development window through benchmarking was approximately seven minutes (13:27:48–13:35 UTC on December 28). Per-language token usage was unavailable.
