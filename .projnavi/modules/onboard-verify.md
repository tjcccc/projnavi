# Onboard And Verify Modules

Onboarding and freshness checks are coupled through `manifest.json`.

`src/core/onboard-scan.ts` scans the repo, respects `.gitignore` as much as practical, ignores common noise directories, hashes relevant files and notes, and records evidence hashes.

`src/core/manifest.ts` keeps manifest writes stable. Generated file entries include hash, size, and category, but not `mtimeMs`. Legacy manifests with `mtimeMs` are still accepted. When effective manifest content is unchanged, `generatedAt` is preserved and `writeManifestIfChanged` avoids rewriting the file.

`src/core/verify.ts` recomputes hashes for manifest, claim, evidence, and glossary paths. Changed or missing evidence marks related claims stale.

The scanner and verifier use ordered batches in `src/core/batches.ts`. Each slot reuses its own hash buffer within a scan. Verification still reads full content. Guide shares a single manifest with verification. For runtime and compatibility measurements see `docs/performance/README.md` and `scripts/perf/run.py`.

Relevant commands:

- `src/commands/onboard.ts`
- `src/commands/verify.ts`

Primary tests:

- `test/verify.test.ts`
- `test/cli.test.ts`
