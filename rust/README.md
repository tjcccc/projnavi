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
```

See the [CLI checks](../docs/performance/README.md) for benchmark options.
