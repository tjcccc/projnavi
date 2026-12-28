# TypeScript performance investigation

## Summary

On 10,000 generated workload files, median guide latency fell from 262.38 to 130.08 ms. Peak guide RSS fell from 131.2 to 91.9 MiB. Verification still reads and hashes every tracked file. Concurrency traded some CPU time for shorter waits. The 100-file guide saved just 2.93 ms. Startup sets much of the floor at small scales. On marifold, guide saved 13 ms. I would benchmark a native prototype before committing to a rewrite.

## Environment and method

Measured on 2026-12-28 with an Apple M6 (Mac18,5, 12 logical CPUs, 32 GiB), macOS 27.3 arm64 build 26C62, Node 26.15.1, pnpm 10.33.2 and Python 3.15.3. Both builds used the same installed packages and compiler. The original was built from a Git archive of `6370e27a32a5a0907e3af1335ec05a70c2b0fdda`. The candidate is the accompanying TypeScript source on `experiment/baseline`. Both measured builds reported 0.5.0 before the checkpoint bump to 0.5.1.

The [runbook](README.md) defines the cases, command prefixes, cache conditions, raw fields and normalization. Each primary row used 21 new processes per implementation after one warm-up each. We alternated order within the pair. Setup and correctness checks were untimed. The real snapshot used marifold commit `594b20198858ba5ce006c5341f3e766c04954655`. It is a substantial project, but its indexed file count is closest to the medium fixture. It has over twice as many evidence paths.

| Workload | Files before setup | Indexed | Evidence | Notes | Metadata bytes | Manifest bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 107 | 71 | 5 | 4 | 17,668 | 14,577 |
| 1,000 | 1,016 | 701 | 50 | 13 | 165,651 | 136,952 |
| 10,000 | 10,106 | 7,001 | 500 | 103 | 1,667,396 | 1,376,497 |
| 100,000 pilot | 101,006 | 70,001 | 5,000 | 1,003 | 16,904,401 | 13,930,302 |
| marifold | 766 | 680 | 122 | 21 | 263,290 | 170,231 |

## Evidence before implementation

An exploratory run used five samples after warm-up and preceded adding the exactly 1 MiB boundary file. At 7,000 indexed paths, medians were 379 ms for repeated onboard, 246 ms for JSON guide, 230 ms for verify and 33 ms for notes. We reran the original against the final fixtures for all reported comparisons.

V8 CPU profiles at a 100 µs sampling interval and temporary timing wrappers around promise-based filesystem operations, hash updates and JSON calls identified the following costs on that fixture. These are single instrumented observations. Async durations overlap and instrumentation adds overhead.

- Onboard spent 1,605 of 2,879 samples idle. It made 15,611 stat calls, 7,713 reads and 420 directory reads. Cumulative waits were approximately 114, 137 and 12 ms respectively. Ignore matching remained visible in the profile but much smaller than file operations. Hash update and digest took about 8 ms, JSON parsing and serialization about 6 ms.
- Verify spent 1,055 of 1,854 samples idle. It performed 7,103 stats solely to create entries for hash comparisons. Stat waits totaled 53 ms, reads 125 ms and hashing about 8 ms.
- Guide spent 1,032 of 1,953 samples idle. It parsed the manifest for ranking and again inside verification. JSON parsing across all inputs took about 4 ms. Path normalization, sorting and allocation were visible. Filtering, ranking and formatting a short brief were secondary to the full freshness pass.
- Notes read only 105 files. Search and note code accounted for 38 of 143 samples. Term matching mattered more here, but total latency was already close to process startup. Empty Node took 19.0 ms versus 23.9 ms for the original version command in a separate 21-run comparison. The difference includes module resolution, setup and output.

## Decisions and trade-offs

1. **Bounded I/O.** In an isolated 7,000-file read-and-hash trial, warm serial promise reads took 117–121 ms, batches of 16 took 49–55 ms and batches of 64 took 36–39 ms. Synchronous whole-file reads took 69–76 ms. The CLI uses up to 64 slots. Results and errors are consumed in input order. When file descriptors run out, it retries the settled batch serially and stays serial for that pass.
2. **Memory limits.** Whole-file parallel verification reached 92 ms in a pilot. A changed file or explicit evidence can be arbitrarily large. We accepted slower chunked reads to bound active hash buffers to 4 MiB per batch. Reusing buffers by slot reduced median guide RSS from about 116 to 92 MiB and latency from 135 to 127 ms in a seven-pair trial. The limit applies to hash buffers only.
3. **Less repeated work.** Verify hashes without a separate stat. Guide passes the same parsed manifest to ranking and verification. Onboard reuses discovery sizes and indexed file hashes for evidence while still reading out-of-index evidence. Batched discovery and evidence reuse together brought an early repeated scan from 407 to 208 ms. These measurements bundle changes. Individual savings are not additive.
4. **Command loading.** Loading only the selected command reduced version from 23.63 to 19.93 ms and notes from 27.66 to 24.91 ms on the small pilot across 15 pairs. Normal CLI entry and package installation are unchanged.
5. **Excluded changes.** Time and size shortcuts miss edits with restored timestamps. A persistent cache or daemon would change lifecycle and invalidation guarantees. Replacing the ignore matcher, weakening freshness or changing tokenization and ranking had little supporting evidence. Leave remaining note reads, manifest serialization and sort costs alone until profiling on a different workload justifies them.

## Results and correctness

On marifold, guide saved 13.18 ms (56.30 to 43.12 ms), verify saved 12.01 ms and onboard saved 22.68 ms. Guide produced the same 2,975 bytes. All 47 primary medians improved. Small-fixture verify P95 increased from 38.64 to 43.48 ms. Large verify median CPU increased from 268.7 to 298.4 ms despite halving latency. Small onboard RSS and large notes RSS also increased. Timing varied across sessions. For example, the first 10,000-file paired run measured 244.50 to 127.71 ms for guide. The table reports the full rerun after adding the file descriptor fallback.

- The 47 paired rows contain 1,974 timed processes. All matched reference status, stdout, stderr and metadata under the documented rules. The separate differential check passed 27 cases each at 100 and 1,000 files. An early harness assertion assumed the first sorted evidence path was route-0. It now targets the path explicitly. The affected matrix was rerun.
- Typecheck, build and 33 Vitest tests passed, including same-size changes with preserved timestamps and deleted evidence. With a hard limit of 64 descriptors the first concurrent build failed. The final retry passed verify and repeated onboarding on a separate 7,002-indexed-file tree. The original CLI accepted the resulting manifest.
- A [100,000-file pilot](../../scripts/perf/results/stress.jsonl) before the descriptor fallback gave median guide 3,685 → 1,123 ms and verify 3,546 → 1,261 ms. Outputs matched. Three samples with wide variation only demonstrate feasibility. The baseline guide ranged from 2,650 to 4,337 ms.
- The [raw matrix](../../scripts/perf/results/samples.jsonl) contains every primary sample. In the table, base is the original and ts is optimized. Real denotes marifold. Peak MiB is median peak RSS. Failure cases deliberately return nonzero status.

| Scale | Case | Pair | Median ms | P95 ms | Speedup | CPU ms | Peak MiB | Out/err bytes | Exit |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | version | base/ts | 24.17 → 20.61 | 25.42 → 21.94 | 1.17× | 24.3 → 20.0 | 58.1 → 53.5 | 6/0 | 0 |
| 100 | onboard | base/ts | 37.99 → 35.30 | 44.15 → 41.02 | 1.08× | 40.4 → 40.9 | 68.8 → 69.1 | 157/0 | 0 |
| 100 | guide | base/ts | 37.36 → 34.43 | 45.83 → 38.12 | 1.09× | 37.7 → 37.6 | 63.4 → 63.1 | 1252/0 | 0 |
| 100 | json | base/ts | 35.59 → 32.27 | 40.61 → 38.23 | 1.10× | 36.2 → 35.3 | 63.5 → 63.2 | 2392/0 | 0 |
| 100 | verify | base/ts | 33.10 → 30.73 | 38.64 → 43.48 | 1.08× | 33.6 → 33.1 | 63.1 → 62.8 | 36/0 | 0 |
| 100 | notes | base/ts | 31.33 → 27.77 | 38.72 → 35.95 | 1.13× | 31.5 → 27.9 | 61.1 → 57.3 | 634/0 | 0 |
| 100 | initial | base/ts | 43.52 → 40.03 | 47.52 → 43.92 | 1.09× | 45.2 → 44.4 | 68.5 → 68.9 | 150/0 | 0 |
| 10000 | version | base/ts | 26.69 → 22.31 | 52.24 → 33.48 | 1.20× | 26.7 → 21.8 | 58.1 → 53.5 | 6/0 | 0 |
| 10000 | onboard | base/ts | 439.21 → 231.88 | 546.05 → 273.15 | 1.89× | 474.3 → 480.2 | 116.9 → 111.1 | 163/0 | 0 |
| 10000 | guide | base/ts | 262.38 → 130.08 | 279.42 → 133.55 | 2.02× | 301.0 → 306.8 | 131.2 → 91.9 | 2026/0 | 0 |
| 10000 | json | base/ts | 259.24 → 128.97 | 262.34 → 130.28 | 2.01× | 299.2 → 306.9 | 131.6 → 92.1 | 3330/0 | 0 |
| 10000 | verify | base/ts | 247.38 → 123.50 | 261.56 → 128.46 | 2.00× | 268.7 → 298.4 | 96.6 → 92.4 | 36/0 | 0 |
| 10000 | notes | base/ts | 34.45 → 31.03 | 35.20 → 32.57 | 1.11× | 36.4 → 34.4 | 66.3 → 68.5 | 1643/0 | 0 |
| 10000 | initial | base/ts | 390.50 → 197.20 | 419.52 → 202.07 | 1.98× | 433.0 → 436.9 | 102.5 → 101.2 | 156/0 | 0 |
| 1000 | version | base/ts | 27.50 → 23.29 | 31.40 → 26.63 | 1.18× | 27.2 → 21.9 | 58.0 → 53.5 | 6/0 | 0 |
| 1000 | onboard | base/ts | 73.15 → 52.58 | 75.59 → 53.84 | 1.39× | 80.8 → 84.3 | 73.5 → 73.1 | 160/0 | 0 |
| 1000 | guide | base/ts | 54.97 → 41.69 | 56.56 → 42.96 | 1.32× | 60.9 → 66.2 | 73.8 → 71.4 | 1852/0 | 0 |
| 1000 | json | base/ts | 54.44 → 41.48 | 55.67 → 43.25 | 1.31× | 60.4 → 65.8 | 73.9 → 71.4 | 3134/0 | 0 |
| 1000 | verify | base/ts | 52.37 → 39.53 | 53.79 → 40.63 | 1.32× | 57.0 → 63.5 | 72.2 → 70.9 | 36/0 | 0 |
| 1000 | notes | base/ts | 29.23 → 27.09 | 29.91 → 28.05 | 1.08× | 29.8 → 27.3 | 61.4 → 58.8 | 1564/0 | 0 |
| 1000 | initial | base/ts | 71.57 → 51.29 | 74.14 → 52.38 | 1.40× | 79.7 → 83.0 | 72.3 → 72.5 | 153/0 | 0 |
| 1000 | miss | base/ts | 53.85 → 40.61 | 55.29 → 41.76 | 1.33× | 59.6 → 65.5 | 73.8 → 71.2 | 349/0 | 0 |
| 1000 | unknown | base/ts | 23.90 → 20.29 | 24.88 → 21.60 | 1.18× | 24.0 → 19.6 | 58.1 → 53.5 | 0/975 | 2 |
| 1000 | usage | base/ts | 26.00 → 21.86 | 28.63 → 24.77 | 1.19× | 25.7 → 21.1 | 58.0 → 53.6 | 0/49 | 1 |
| 1000 | non-strict | base/ts | 52.61 → 40.21 | 65.86 → 50.48 | 1.31× | 57.2 → 64.4 | 72.3 → 71.0 | 170/0 | 0 |
| 1000 | deleted-guide | base/ts | 55.15 → 41.57 | 62.60 → 46.38 | 1.33× | 61.1 → 66.7 | 73.9 → 71.4 | 3818/0 | 0 |
| 1000 | invalid-warn | base/ts | 53.96 → 40.73 | 54.66 → 41.68 | 1.32× | 59.6 → 65.2 | 73.6 → 71.0 | 1405/0 | 0 |
| 1000 | invalid | base/ts | 24.42 → 23.58 | 25.64 → 24.61 | 1.04× | 24.9 → 23.5 | 58.4 → 57.3 | 0/61 | 1 |
| 1000 | missing-guide | base/ts | 29.80 → 28.80 | 30.72 → 29.59 | 1.03× | 30.6 → 29.4 | 61.6 → 61.1 | 1934/0 | 0 |
| 1000 | one | base/ts | 51.84 → 39.51 | 53.10 → 40.34 | 1.31× | 56.4 → 62.9 | 72.3 → 71.0 | 0/170 | 1 |
| 1000 | one-scan | base/ts | 71.83 → 51.91 | 81.09 → 58.78 | 1.38× | 80.0 → 83.8 | 73.5 → 73.2 | 153/0 | 0 |
| 1000 | 1% | base/ts | 51.25 → 39.07 | 55.13 → 44.59 | 1.31× | 56.0 → 63.5 | 72.3 → 70.9 | 0/554 | 1 |
| 1000 | 1%-scan | base/ts | 72.44 → 52.03 | 74.14 → 55.60 | 1.39× | 80.5 → 83.8 | 73.5 → 73.0 | 153/0 | 0 |
| 1000 | 30% | base/ts | 52.24 → 39.42 | 53.78 → 42.07 | 1.32× | 56.5 → 62.8 | 72.3 → 71.0 | 0/13437 | 1 |
| 1000 | 30%-scan | base/ts | 72.58 → 52.22 | 78.09 → 55.63 | 1.39× | 80.5 → 84.1 | 73.4 → 72.8 | 153/0 | 0 |
| 1000 | deleted | base/ts | 51.97 → 39.37 | 52.48 → 40.23 | 1.32× | 56.4 → 63.4 | 72.2 → 70.8 | 0/147 | 1 |
| 1000 | deleted-scan | base/ts | 73.98 → 52.34 | 83.92 → 63.31 | 1.41× | 81.8 → 84.0 | 73.5 → 72.8 | 153/61 | 0 |
| 1000 | added | base/ts | 52.07 → 39.57 | 56.80 → 44.26 | 1.32× | 56.7 → 63.4 | 72.2 → 70.9 | 36/0 | 0 |
| 1000 | added-scan | base/ts | 71.55 → 51.66 | 73.30 → 52.52 | 1.39× | 79.9 → 83.4 | 73.5 → 73.1 | 153/0 | 0 |
| 1000 | missing | base/ts | 24.58 → 23.00 | 25.41 → 24.46 | 1.07× | 25.0 → 22.9 | 58.5 → 57.4 | 0/49 | 1 |
| 1000 | missing-scan | base/ts | 72.04 → 52.61 | 82.67 → 61.32 | 1.37× | 79.9 → 84.0 | 72.3 → 72.5 | 153/0 | 0 |
| real | version | base/ts | 24.09 → 20.32 | 25.05 → 21.56 | 1.19× | 24.2 → 19.6 | 58.1 → 53.5 | 6/0 | 0 |
| real | onboard | base/ts | 79.28 → 56.60 | 83.47 → 58.89 | 1.40× | 87.3 → 87.6 | 75.2 → 75.5 | 161/0 | 0 |
| real | guide | base/ts | 56.30 → 43.12 | 59.13 → 44.74 | 1.31× | 62.4 → 67.7 | 74.3 → 72.7 | 2975/0 | 0 |
| real | json | base/ts | 55.96 → 43.15 | 57.00 → 43.84 | 1.30× | 62.0 → 67.8 | 74.4 → 72.7 | 6446/0 | 0 |
| real | verify | base/ts | 52.70 → 40.69 | 53.46 → 41.92 | 1.30× | 57.4 → 64.7 | 72.9 → 72.4 | 36/0 | 0 |
| real | notes | base/ts | 29.63 → 26.86 | 30.75 → 27.53 | 1.10× | 30.3 → 27.4 | 61.9 → 59.6 | 4769/0 | 0 |

## Verification follow-up

The original small verify P95 increased by 4.84 ms (12.5%), from 38.64 to 43.48 ms. In a [follow-up](../../scripts/perf/results/verification-review.jsonl) using the 0.5.1 version alignment, 101 samples per build after one warm-up gave 32.83 ms for the reference and 30.40 ms for optimized TypeScript. The original tail regression did not reproduce. Treat both sessions as observations under uncontrolled host load.

The CPU increase did reproduce. In the primary 10,000-file matrix, median CPU rose 11.1% for verify, 1.9% for guide and 1.2% for repeated onboard. On marifold those increases were 12.9%, 8.4% and 0.4%. The separate verify trial below used 15 samples per build on 10,000 files. The third executable was a disposable copy of the optimized build with only the batch limit reduced from 64 to 16. Use `--only verify --repeat 15 --sizes 10000` with labels base, ts and less. For the small trial use 101 repetitions and size 100. The three-program order alternated forward and reverse, leaving ts in the middle.

| Build | Median wall ms | Median CPU ms | Median peak MiB |
| --- | ---: | ---: | ---: |
| Reference | 229.51 | 249.8 | 96.5 |
| 64 slots | 121.30 | 298.2 | 92.4 |
| 16 slots | 136.65 | 302.8 | 91.5 |

Keep 64 slots. Against the reference, this trial spent 48.4 ms more CPU (+19.4%) and saved 108.21 ms elapsed (47.1%). Fewer slots lost latency without saving CPU. The CLI favors interactive response time. Revisit the decision if concurrent invocations compete for a fixed CPU budget.

## Limitations and next comparison

This is a local, generally warm filesystem study on one host and one Node version. Neither cold caches, other platforms, slow network mounts, power state nor background load were controlled. Concurrent writers can race a scan. Use stable snapshots for comparisons. Both implementations still scale with tracked bytes and path count. Batching can wait on a slow file, and shared CPU or storage can make higher concurrency less helpful. No speedup should be extrapolated to end-to-end agent work without measuring invocation frequency and agent latency.

A native CLI could save startup time, allocations and filesystem scheduling overhead. The possible gain is more compelling for large repositories, repeated invocations or CPU-constrained hosts. Test release binaries against this optimized implementation and the [behavioral contract](contract.md) on the same snapshots. Compare time, CPU, RSS, packaging and maintenance independently. Branch future Rust and Blood work from the same baseline revision. Neither port has been evaluated.
