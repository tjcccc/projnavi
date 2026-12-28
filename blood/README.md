# Blood CLI experiment

The independent Blood executable targets projnavi 0.5.1 at checkpoint `28e00de638bfb514150cfbefa60cc274f36fd97a`. The [shared contract](../docs/performance/contract.md) and the local TypeScript reference define behavior.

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
compare_blood --repeat 7 --sizes 100,1000,10000
compare_blood --repeat 7 --repo ../marifold --query 'agent event'
python3 scripts/perf/report.py < blood/samples.jsonl
```

## Design

- The executable runs independently of Node and Python. Static help and policy strings in `assets.blood` come from the local TypeScript templates and help output. The CLI uses Blood services for filesystem, arguments, clock and streams. The only explicit FFI permission is getcwd for rendering integration paths.
- Discovery walks regular files using root ignore rules, prunes excluded directories and checks size before reading. Hashing is sequential. Each SHA-256 covers the full file, including explicitly referenced paths. Verification merges current references with the manifest, hashes each target once and retains claim links for filtering warnings.
- Derived JSON records define the wire format. Cursor-based diagnostics distinguish malformed syntax from schema errors and retain valid glossary entries. The compiler requires explicit handling of each fallible operation. The JSON omission attribute required care because an empty list of claim IDs must survive on glossary-only evidence.
- Ranking stores indices into the parsed records and shares tokenization between notes and guide. The brief renderer owns the ordered output fields. The comparator handles ASCII punctuation and case ties for the tested English locale.
- Setup refreshes managed blocks, preserves surrounding text and honors separate skill and document targets. Test it only in scratch directories with disposable HOME and CODEX_HOME.

## Limits

Blood 0.0.25 is pre-alpha. These results cover the tested compiler and host. Further differential cases are needed for non-ASCII collation, complex gitignore escaping and character classes, JavaScript date and number coercion, corrupt manifests, permission errors and platform-specific filesystem diagnostics. The implementation reads one whole file per digest, so unusually large explicit evidence can raise memory use. No daemon or persistent cache is involved.

## Validation and measurements

The shared acceptance run covers 31 scenarios each at 100, 1,000 and 10,000 generated files plus six against an archive of marifold commit `594b20198858ba5ce006c5341f3e766c04954655`. The comparison checks process status, both output streams, metadata, source integrity and cross-reading of new manifests. See the [runbook](../docs/performance/README.md) for normalization.

Five Blood tests cover tokens, ignore rules, section preservation, ordering and malformed records. Sixteen additional disposable comparisons exercised init and integrate twice, followed by onboard and verify, checking both process output and file contents except generation time. Targets included no options, custom document and skill directories, four named agents, and Codex and Claude with repo-doc. A local smoke comparison also matched the reference output for 21 inputs each to guide JSON and notes, including usage errors.

Timing used Node 26.15.1 and Python 3.15.3 on the same host with one warm-up and seven measured launches per implementation per case. These are preliminary medians with uncontrolled filesystem caches. P95 is the largest observation at this sample count. The [raw rows](samples.jsonl) include CPU time, peak RSS and output metadata.

All 99 acceptance cases and all 16 disposable comparisons passed. Blood check, lint, test and release build passed. The reference passed typecheck, lint and 33 tests.

| Guide input | TypeScript median ms | Blood median ms | Speedup | Peak RSS MiB, TS → Blood |
| --- | ---: | ---: | ---: | ---: |
| 100 | 29.91 | 3.50 | 8.54× | 63.1 → 3.3 |
| 1,000 | 42.32 | 10.70 | 3.96× | 71.1 → 4.1 |
| 10,000 | 128.32 | 87.09 | 1.47× | 92.0 → 9.6 |
| marifold | 45.34 | 12.45 | 3.64× | 72.8 → 3.8 |

Blood had lower median latency across the 27 timed cases. The advantage narrows on larger workloads. At 10,000 files guide P95 was 132.82 ms against 140.53 ms, a much smaller gap than the median. Large-tree verify used 82.0 ms median CPU against 298.3 ms. Recheck tails with longer runs before drawing conclusions.

An earlier trial took 35.45 ms for initial onboarding at 100 files against 34.07 ms for TypeScript. The standard text writer flushes both the file and directory. Switching new templates to atomic replacement without those extra flushes brought the median to 12.54 ms. Existing files still use the permission-preserving writer. New templates use the atomic writer's creation mode subject to umask. This matches the reference's lack of a power-loss durability guarantee.

The recorded workspace clock ran from 13:35:21 to 15:26:41 UTC on December 28, 2026 through final measurements. A clock gap of over 100 minutes between adjacent development steps makes this unsuitable as an active development duration. Active time and model token counts were unavailable.
