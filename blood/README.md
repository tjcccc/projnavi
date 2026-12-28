# Blood CLI experiment

This experimental Blood CLI targets projnavi 0.6.0. Compare it with the local TypeScript reference using the [shared contract](../docs/performance/contract.md). Historical measurements used the v0.5.1 baseline at `28e00de`.

## Build and compare

Tested with [Blood](https://github.com/anomalyco/blood) 0.0.25 (store vintage #e480e909), its bundled standard library and Apple Clang 21.0.0 on macOS 27.3 arm64. No third-party Blood packages. Put the compiler on PATH and run from the repository root.

```sh
(cd blood && blood test && blood check && blood lint && blood build --release)
blood/navi --version
blood/navi guide 'guide ranking'
pnpm install --frozen-lockfile
pnpm build
compare_blood() {
  python3 scripts/perf/run.py --cli "ts=node '$PWD/dist/cli.js'" --cli "blood='$PWD/blood/navi'" "$@"
}
compare_blood --check --sizes 100,1000,10000
compare_blood --check --repo ../marifold --query 'agent event'
```

See the [CLI checks](../docs/performance/README.md) for benchmark options.
