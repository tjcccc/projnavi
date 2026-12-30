# Onboard And Verify Modules

Onboarding and freshness checks are coupled through `manifest.json`.

`src/core/onboard-scan.ts` scans the repo, respects `.gitignore`, drops submodule contents and everything else Git ignores through `src/core/git-ignore.ts`, ignores common noise directories, hashes relevant files and notes, and records evidence hashes.

`src/core/manifest.ts` keeps manifest writes stable. Generated file entries include hash, size, and category, but not `mtimeMs`. Legacy manifests with `mtimeMs` are still accepted. When effective manifest content is unchanged, `generatedAt` is preserved and `writeManifestIfChanged` avoids rewriting the file.

`src/core/verify.ts` recomputes hashes for manifest, claim, evidence, and glossary paths. Changed or missing evidence marks related claims stale. `src/core/line-ranges.ts` checks evidence line ranges on the same bytes: invalid ranges fail and cap guide confidence, likely placeholders are listed for review.

The scanner and verifier use ordered batches in `src/core/batches.ts`. Each slot reuses its own hash buffer within a scan. Verification still reads full content. Guide shares a single manifest with verification. For runtime and compatibility measurements see `docs/performance/README.md` and `scripts/perf/run.py`.

Source and test discovery covers Python, SQL, web templates, stylesheets and other common languages. Re-run onboarding after upgrading. During guide queries an optional synchronous callback inspects the bytes already being hashed. No source text is persisted.

Relevant commands:

- `src/commands/onboard.ts`
- `src/commands/verify.ts`

Primary tests:

- `test/verify.test.ts`
- `test/reliability.test.ts`
- `test/cli.test.ts`
