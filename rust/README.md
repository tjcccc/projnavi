# Rust CLI experiment

This experimental Rust CLI targets projnavi 0.6.0. Compare it with the local TypeScript reference using the [shared contract](../docs/performance/contract.md). Historical measurements used the v0.5.1 baseline at `28e00de`. Run from the repository root.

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
