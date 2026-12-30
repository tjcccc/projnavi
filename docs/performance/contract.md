# CLI comparison contract

This contract describes the 0.5.x reference. Later releases intentionally differ, for example in Git ignore handling, plural matching and evidence line checks. See the [changelog](../../CHANGELOG.md).

Use commit `6370e27a32a5a0907e3af1335ec05a70c2b0fdda` as the behavioral reference. Run from the fixture root. The original comparison used 0.5.0. For checkpoint comparisons use matching version strings on both sides as described in the runbook. Match stdout, stderr, trailing newlines, status and ordered JSON arrays. The original CLI and its tests settle details outside this summary.

## Repository and state

- Interpret paths relative to the working directory. Store normalized forward-slash paths. Traverse real files and directories in deterministic order, honor the root `.gitignore` with the reference matcher, skip symlinks and prune `.git`, `node_modules`, `dist`, `build`, `coverage`, `.next`, `.turbo` and `.projnavi`.
- Preserve the classifier in `src/core/onboard-scan.ts`. Files over 1 MiB are excluded from discovery. Test paths take priority, followed by known configs, README and Markdown, then supported source extensions. Explicit evidence can cover otherwise excluded files.
- `onboard` initializes missing scaffold files, respects user edits and writes schema v1. Include SHA-256 of raw bytes, size, category, inventory, notes and sorted claim IDs per evidence path. Accept legacy timestamps. Preserve generation time and bytes on unchanged runs. A newly discovered file enters the index on onboarding.
- `verify` checks the union of manifest files, notes, evidence, claim paths and glossary paths. Distinguish changed, missing and referenced-but-untracked paths. Check content even when size and timestamps agree. Changed or missing evidence makes linked claims stale. Keep report order and deduplication. Exit 1 on freshness failures with diagnostics on stderr. `--non-strict` reports them on stdout with status 0.
- Claims are JSON Lines. Glossary JSON contains a terms array. Preserve parser warnings and `--strict` behavior. Notes include project Markdown and direct Markdown children in modules and flows.

## Queries and integration

- `guide` verifies freshness before ranking. Use the same case folding, token boundaries, phrase and overlap weights, confidence adjustment, stale multiplier (0.25), thresholds and locale-sensitive tie breaks as `src/core/search.ts` and `src/core/guide-ranking.ts`. Preserve warning text, paths, line references, evidence order and suggested tests. `--max-items` only caps Read first. Match text and `--format json`.
- `notes` searches notes, terms and claims without a repository freshness scan. Return up to ten per group. Preserve version aliases, help and failure behavior including status 2 for unknown commands.
- Preserve idempotent integration writes and managed policy markers, user text outside them, skill locations, and `--repo-doc` behavior. Exercise installers only in disposable homes and working copies. The timed suite excludes installers. Keep the TypeScript integration and entrypoint tests as additional acceptance criteria.

## Ranking rules

Lowercase text and keep unique matches of `[a-z0-9][a-z0-9_/-]*` longer than one character. Phrase matching uses case-insensitive substring containment with a trimmed nonempty needle. Score each field once for a phrase bonus and once per distinct shared token for overlap.

| Record | Phrase bonuses | Token weights |
| --- | --- | --- |
| Claim | claim 8, any keyword 10, any topic 6 | claim 2, keywords 3, topics 3, paths 2 |
| Glossary | term 10, any alias 10, any topic 5 | term 3, aliases 3, topics 2, mappings 1, paths 2 |
| Note | title 7, body 4 | title 2, body 0.75 |

Claim text and note body must contain the task for the phrase bonus. Other fields accept containment in either direction. Multiply claim scores by `0.5 + 0.5 * confidence`, then by 0.25 if stale. Records with an exact phrase reason require score ≥ 4. Topic bonuses alone do not count as exact phrase reasons. Otherwise require ≥ 3 for at most one task token, or ≥ 6 and two distinct matching tokens for longer queries.

Sort by descending score and break ties with the reference locale ordering of claim ID, term or note path. Build Read first from up to two strong leading notes, paths and evidence of the first eight claims, paths of the first five glossary terms, then up to two supporting notes. If there are no file matches, append up to four ranked notes instead. Deduplicate paths in encounter order before capping at eight by default. Match the reference on the same host locale for thresholds and exact explanation strings.

## Port acceptance

Run the [differential suite](README.md) first. It checks exact process output, parses JSON and checks metadata. Manifest rewrites compare parsed objects with generated time masked. Unchanged metadata must match byte for byte. The check suite also verifies freshly generated manifests with both executables and checks file contents outside the metadata directory. Run it before timing trusted binaries. Add targeted tests before claiming parity on other platforms, file permission errors, Unicode ordering, malformed manifests or concurrent edits.
