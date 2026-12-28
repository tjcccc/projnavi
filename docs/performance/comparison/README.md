# What is a faster repository guide worth?

projnavi is a local command-line tool for coding agents. A maintainer records project notes, concepts and claims linked to files. The `onboard` command inventories the repository. Given a task, `guide` checks the underlying files for changes and ranks what to read first. A fast answer is useful only if an agent can trust its evidence and warnings.

**Keep optimized TypeScript as the primary implementation.** On a real repository, marifold, its median guide response took 42.75 ms. Rust reduced that to 9.86 ms and Blood to 11.50 ms. Both are meaningful technical gains. For an occasional interactive command, saving about 31–33 ms is a weak reason to change how users install the tool or to accept different file selection. At 100,000 generated files the case for Rust is stronger. It saved almost half a second per guide request.

The most consequential difference appeared outside the original benchmark. One implementation reported fresh data when its claims file was unreadable. Another missed a case-insensitive ignore rule. Even the reference excluded a file that Git explicitly re-included.

[Reproduction guide](method.md) · [All measurements](measurements.md) · [Compatibility matrix](compatibility.md) · [Raw data](../../../scripts/perf/results/phase3/)

## Four checkpoints, one machine

We exported and built the original TypeScript `6370e27`, optimized TypeScript `28e00de`, Rust `cd329ec` and Blood `15fc85c` from Git on an Apple M6 with 32 GiB RAM. No implementation source changed. We launched each as a separate process, rotated execution order and checked both output streams, exit status and metadata before accepting comparisons. All four agreed on the timed cases after accounting for the original version string.

The study has 45 timing rows. Each primary case through 10,000 files and marifold has 30 measured processes per implementation after one warm-up. Eleven supplemental changes at 1,000 files have ten each. The 100,000-file runs have three each. Filesystem caches were uncontrolled and generally warm. The [method](method.md) explains the workloads, checks and limitations.

![Median guide times with separate horizontal scales for each repository](guide.svg)

### Guide latency

Times are median milliseconds. Ratios in the final two columns use optimized TypeScript as the numerator. Values below one mean the native program took longer.

| Input | Original TS | Optimized TS | Rust | Blood | TS / Rust | TS / Blood |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 31.94 | 30.00 | 5.48 | 3.40 | 5.48× | 8.82× |
| 1,000 | 52.63 | 40.59 | 8.65 | 10.02 | 4.69× | 4.05× |
| marifold | 55.70 | 42.75 | 9.86 | 11.50 | 4.33× | 3.72× |
| 10,000 | 250.44 | 129.65 | 54.56 | 85.01 | 2.38× | 1.53× |
| 100,000 | 2,481.41 | 1,032.85 | 546.31 | 1,138.87 | 1.89× | 0.91× |

**1. How much did TypeScript optimization buy?** Guide improved by 6% at 100 files, 23% on marifold, 48% at 10,000 and about 58% in the stress test. At 10,000 files verify fell from 239.96 to 122.03 ms and initial onboarding from 389.01 to 196.22 ms. This independently reproduces the broad pattern in the [earlier investigation](../report.md).

The source changes explain why the gain grows with the tree. The optimized command loads modules on demand, reuses the manifest, hashes in reusable buffers and issues ordered batches of up to 64 reads with a serial fallback under descriptor pressure. More work can overlap. At 10,000 files median guide CPU actually rose from 290.27 to 308.53 ms while wall time nearly halved. These four builds cannot isolate the contribution of each change.

**2. What extra benefit did native code provide?** It reduced process startup, memory and, in most cases, end-to-end latency. The following table shows marifold median and P95 in milliseconds.

| Task | Original TS | Optimized TS | Rust | Blood |
| --- | ---: | ---: | ---: | ---: |
| Version | 23.16 / 24.59 | 19.91 / 21.64 | 3.03 / 3.27 | 2.24 / 2.34 |
| Notes | 29.41 / 31.74 | 26.51 / 28.34 | 4.01 / 4.24 | 2.80 / 3.21 |
| Guide | 55.70 / 65.48 | 42.75 / 44.53 | 9.86 / 10.19 | 11.50 / 12.63 |
| Guide JSON | 55.15 / 56.42 | 43.07 / 44.84 | 9.87 / 10.15 | 11.64 / 12.17 |
| Verify | 51.91 / 53.55 | 40.47 / 42.06 | 8.89 / 9.17 | 10.92 / 11.21 |
| Repeat onboard | 75.25 / 76.89 | 55.82 / 57.17 | 13.02 / 13.27 | 18.07 / 18.50 |

The cost of starting the optimized CLI is substantial next to 42.75 ms, but the version path skips command-specific imports. Subtracting its latency would give an unreliable estimate of pure algorithm cost. Notes skips repository verification in every implementation. This favors low startup overhead even on large trees.

### Where the time goes

| 10,000-file guide | Median ms | P95 ms | CPU ms | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| Original TS | 250.44 | 255.79 | 290.27 | 131.15 |
| Optimized TS | 129.65 | 149.88 | 308.53 | 91.91 |
| Rust | 54.56 | 55.80 | 311.17 | 17.28 |
| Blood | 85.01 | 94.00 | 83.68 | 9.59 |

Rust used up to eight Rayon workers and 32 KiB streaming buffers. Blood hashed one file at a time using whole-file reads. Rust finished first at 10,000 files while spending about as much CPU as optimized TypeScript. Blood spent about a quarter of Rust's CPU and used less memory. At 100,000 files Blood used 67.75 MiB peak RSS against Rust's 143.02 and optimized TypeScript's 220.59. Large explicit evidence files could change this comparison.

Changing 1% or 30% of the 701 indexed files at the 1,000 scale hardly changed verification time. For example, optimized TS measured 38.44 ms unchanged, 39.32 ms at 1% and 38.75 ms at 30%. All implementations inspect contents. The measured speedups do not require skipping hashing on unchanged files. A newly added file enters the index on onboarding. Verify alone does not rediscover the tree.

## What the shared suite missed

All 68 shared scenarios across two synthetic scales and marifold passed for the three matching versions. The two TypeScript checkpoints also agreed on those 68 cases under the [version comparison rules](method.md). The [42 additional checks](compatibility.md) were developed after the implementations were frozen. Optimized TS matched the original exactly in 37, Rust in 32 and Blood in 26. This is a deliberately difficult set, with no weighting for frequency or severity.

All four detected same-size edits with the original timestamp restored, deletion, changed notes and a last-byte edit in a 2 MiB evidence file outside normal discovery. They handled the tested symlink loop, space and punctuation paths, globstar, repeated integration writes, four parallel readers and a 48-descriptor limit consistently. These observations cover specific cases. Concurrent writers, power loss, disk exhaustion and other platforms remain untested.

| Severity | Finding | Practical consequence |
| --- | --- | --- |
| High | Blood returned 0 and reported fresh data on an unreadable claims file. The other three exited 1. An unreadable tracked source was reported as missing and strict guide still returned 0. | Agents can receive incomplete guidance with a successful status. Blood's `model.blood` falls back to an empty string on read errors and `verify.blood` collapses failed reads into missing paths. |
| High for compatibility | Rust included six files excluded by the reference's case-insensitive `SRC/*.TS` rule. Blood indexed three excluded class matches and two escaped literal filenames. | Extra paths enter the index. Repository boundaries depend on ignore behavior. The unseen cases here increased work in the ports. |
| Medium | TypeScript pruned a re-included directory under nested negation. Rust and Blood included `src/a/keep.ts`. | A reference bug makes the technically correct Git behavior incompatible with the current CLI. |
| Medium | Blood changed Unicode test ordering and the top six tied evidence items. It treated a partly invalid manifest as missing and accepted an empty evidence line range in strict mode. | Deterministic output can still point agents to different files or suppress input errors. |
| Medium | Blood stopped onboarding on a denied file where the reference warned and continued. It classified a corrupt manifest as absent. Rust returned different error strings for OS and JSON failures. | Diagnostics and failure recovery differ. Scripts matching stderr can break. |
| Low | Both native parsers rejected a non-ISO date accepted by JavaScript and the hexadecimal cap `0x2`. Blood emitted `0.0` instead of `0` for empty guide confidence. | Number spelling differs at the byte level. Date and numeric coercion need an explicit policy. |

The five optimized TypeScript mismatches all involved exceptional paths. Status agreed, but Node stack traces differed on file and claims permissions, directory access, reading a directory as a file and invalid manifest JSON. The dispatch code returns asynchronous commands from inside a try block without awaiting their rejection. Unhandled runtime diagnostics include paths and line numbers. Treating every such byte as a stable interface is brittle. The comparison retained those differences.

**Reference behavior versus intended behavior.** For the four root rules below, Git's last matching rule re-includes the file. The installed `ignore` library returns true for `src/a` and false for `src/a/`. Both TypeScript scanners pass the directory name without a slash and prune it before checking its children.

```gitignore
src/*
!src/a/
src/a/*
!src/a/keep.ts
```

The [contract](../contract.md) deliberately specifies the root ignore file only. Nested ignore files have no independent effect. The unresolved issue is whether exact reference quirks or Git semantics should govern edge cases. Likewise, the date validation message requests ISO timestamps while the reference actually uses JavaScript date parsing. Resolve these ambiguities before using the reference as an unconditional oracle. The intentional release-version difference is accounted for separately.

## Engineering and production fit

**3. Does the native gain pay for a rewrite?** For the current tool, no. The native prototypes exist, but finishing a migration would require fixing compatibility, testing and shipping binaries on every supported host, and maintaining that path. At marifold's measured medians even 100 serial guide calls would save about 3.3 seconds with Rust, assuming every wait is on the critical path. At 100,000 files the same calculation gives about 49 seconds. These are illustrations, not observed usage. There is no measured call frequency or maintenance budget to establish financial payback.

**4. Which implementation should ship?** Optimized TypeScript. It has the existing npm installation, integration tests and data model. It retained the original's successful results in these checks and greatly improved large-tree latency. The original remains useful as a historical control. Its lower CPU use on some workloads does not offset the longer waits for this interactive product.

| Implementation | Architecture and maintenance | Deployment and reliability |
| --- | --- | --- |
| Original TS | Command handlers over deterministic modules. Straightforward sequential reads and more eager initialization. | Existing Node 20+ workflow. Slowest full scans. Shares the reference ignore and diagnostic problems. |
| Optimized TS | Same boundaries with lazy imports, pooled buffers, ordered asynchronous reads and serial retry. More concurrency logic to test. | Existing npm command, one direct production dependency, no per-platform binary release process. Fix the directory matching and error handling independently of language choice. |
| Rust | Five source modules, streaming hashes, ICU collation, Rayon, ordered results and dynamic JSON values. Libraries cover much of the hard work. Dynamic fields and copied templates need careful review during schema changes. | One executable on this host. Strongest large-tree latency. Six direct crates and 103 package entries in Cargo.lock including the root and platform-specific entries. Needs a release matrix, equivalent integration coverage and decisions on ignore, dates and diagnostics. |
| Blood | Typed records and explicit services separate CLI, discovery, scoring and rendering. Uses bundled JSON and hashing. Handwritten glob and ordering code expand the compatibility burden. Broad fallback handling conceals read errors. | Smallest binary, fast startup and low CPU. Pre-alpha compiler, no third-party package dependencies here. Platform validation, stable compiler provisioning and error handling are unresolved. |

### Build and distribution measurements

One run per build state, seconds. The last two columns give bytes. For TypeScript the installed code column counts dist alone. For native builds it counts the executable.

| Checkpoint | Clean | Entry touched | No change | Installed code | Compressed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original TS | 0.4984 | 0.4418 | 0.4234 | 88,488 | 24,353 |
| Optimized TS | 0.7894 | 0.4376 | 0.4338 | 90,802 | 36,467 |
| Rust | 6.9039 | 0.8630 | 0.0384 | 3,846,928 | 1,455,238 |
| Blood | 0.6880 | 0.0102 | 0.0083 | 783,393 | 375,988 |

Build inputs were fresh exports with cached dependencies and an empty project output directory. Blood used a new store with its bundled standard library. Dependency installation is excluded. The incremental probe touched the entrypoint timestamp without editing contents. Cargo recompiled the local crate, Blood could reuse identical content and both pnpm builds clear dist every time. This measures invalidation overhead only. A substantive edit could produce different results. See [build records](../../../scripts/perf/results/phase3/builds.jsonl).

TypeScript's compressed size is the npm dry-run package including documentation and excluding dependencies. Its CLI entry scripts are 6,309 and 6,377 bytes. Each needs ignore 7.0.5 (63,384 installed bytes) and a shared Node runtime (147,683,328 executable bytes here). Charging all of Node to one CLI exaggerates the marginal cost on a development machine with Node already installed. Native compressed sizes are gzip estimates for a single executable, excluding installers and signing. On this Mac, otool reported libSystem for both and CoreFoundation for Rust. No native package was released or tested through an end-user installer.

### How competitive is Blood?

**5. Blood is competitive on startup, notes, CPU and memory.** It won every measured version and notes median. At 100 files it answered guide in 3.40 ms against Rust's 5.48 ms. Yet initial onboarding already favored Rust at that scale. At 10,000 files Rust delivered guide about 1.56× faster. In the stress run Rust was 2.08× faster and optimized TypeScript overtook Blood on guide, JSON and verify. Different hashing strategies, schedulers, allocators, error policies and libraries all contribute. The results describe these programs on this host. They do not establish an intrinsic ordering of languages.

**6. What supports agent-friendly development?** An agent built a working standalone program using Blood's bundled guidance, signature lookup, diagnostics, tests and standard library. Five local Blood tests and the differential checks demonstrate feasibility. During development the compiler identified a borrowed argument passed where ownership was required, flagged unhandled JSON errors and explained how to declare the getcwd capability. Those messages suggested specific corrective actions. Package entry configuration, explicit failure handling and service wiring also required iteration. The Rust implementation report records a directory matcher error caught by comparison tests. Cargo, rustfmt, Clippy and established crates supplied a familiar development path. The Blood compiler used here reported that formatting was unavailable.

These are development observations, with no comparable count of compiler failures, documentation lookups, retries or successful fixes per attempt. The Rust notes record roughly seven minutes through benchmarking. Blood's clock window contains a discontinuity of over 100 minutes. Neither supplies a controlled measure of active work. Per-language model token counts and human intervention costs were unavailable. The implementations were developed sequentially with experience of the same reference, so learning effects are possible. Inspect the original notes locally with `git show cd329ec:rust/README.md` and `git show 15fc85c:blood/README.md`.

My engineering judgment favors Rust for a future native target. The available libraries and toolchain reduce the amount of custom platform behavior this project would own. Blood's build reuse and diagnostics are promising. The experiment cannot show that an agent writes Blood faster, spends fewer tokens, needs less documentation, recovers from errors more easily or produces fewer defects. Source length and runtime rankings cannot answer those questions.

## Product value, separately measured

**7. What does projnavi give a coding agent?** The [existing dry run](../../benchmark-plan.md) asks where to implement compact, high-precision guide output. The [recorded replay](../../../scripts/perf/results/phase3/navigation.json) used a clean local checkout of optimized TypeScript. It compared two fixed command sequences.

| Protocol | Commands | Bytes | Lines | Estimated tokens | Wall ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Status, tree, search and reads | 10 | 66,293 | 1,086 | 16,574 | 25 |
| Guide and selected reads | 6 | 24,794 | 650 | 6,199 | 36 |

The guided protocol saved **62.6% of output bytes** and 40% of commands. It took 11 ms longer in this single replay. Estimated tokens are bytes divided by four, rounded up. They are an output proxy, with no model token accounting or measurement of completed development tasks.

All three required targets appeared first, followed by CLI dispatch. These are the ranking engine, guide handler, guide tests and argument parser. There were no stale warnings. The other four suggestions were neighboring command handlers that I would defer. The suggested tests also included fixture data and documentation. The guide did not foreground the README, which would matter before shipping a new flag.

The benchmark hard-codes both read lists. Both protocols read the same core excerpts. The guided path omits the broad search, tree, status, README and TODO, and does not open every suggestion. A developer who already knows the entrypoint could use a narrow search and avoid much of that overhead. Existing [project observations](../../../.projnavi/flows/benchmark-guide.md) also favor scattered ownership and unfamiliar terminology over obvious single-slice tasks. Curated evidence must stay current. Missing cross-domain links can leave an important caller undiscovered.

## Decision and remaining uncertainty

**8. What remains unsupported?** One host, one real project, one fixed navigation task and correlated synthetic fixtures cannot establish general developer productivity, energy savings, cross-platform parity, total maintenance cost or a universal language winner. No thermal controls, independent machine replications or confidence intervals were available. The stress observations are descriptive. The compatibility suite is finite. Some strict differences arise from runtime stack text, while apparently successful responses can hide missed evidence.

Keep one production implementation. If real usage later shows a sustained large-repository bottleneck, Rust is the candidate to reconsider. First settle ignore, validation and error semantics, convert the uncovered cases into regression requirements, verify format and installer compatibility across supported operating systems, and cost the binary distribution path. Require representative latency and correctness evidence before offering an opt-in binary with an easy return to the TypeScript CLI. No migration is warranted on the current evidence.
