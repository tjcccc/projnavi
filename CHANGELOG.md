# Changelog

## 0.7.2 - Submodules and evidence reliability

- A Git submodule no longer disables ignore filtering for the rest of the repository. The parent repository leaves submodule contents out of its index, since a clone can lack them. Files named in claims are still tracked.
- `guide` does not report high confidence when a matching claim has invalid evidence lines. Recommended files are unchanged.

## 0.7.1 - Reliable manifests and matching

- Run `projnavi onboard` after upgrading. Discovery now leaves out files Git ignores through nested ignore files, `.git/info/exclude` or a global ignore file. Such files entered the shared manifest and made `verify` fail on every other machine. Tracked and explicitly referenced files are kept.
- When source matches and project notes point to different files, `guide` shows both at low confidence. It previously dropped the matching claims.
- Simple plurals match their singular, so `labs` finds `lab`. Three-letter source terms match whole words and camelCase parts only, so `FAS` no longer matches `breakfast`.
- `verify` fails when an evidence range is invalid or starts after the last line. Ranges that cover only line 1 of a longer file, or run past the end, are listed for review on stderr without failing. `onboard` reports how many claims have no line ranges at all.

## 0.7.0 - Source discovery and compact navigation

- Run `projnavi onboard` after upgrading to refresh the inventory. Discovery now covers Python, SQL, HTML, stylesheets, Swift and more languages. Repeated onboarding respects removed example notes in initialized projects.
- Guide checks indexed source and test content during freshness verification. It can surface related templates, tests and migrations even without a matching claim. Source-only results have low confidence.
- Default text groups evidence and skips empty warnings. Use `--detailed` for additional evidence and note match reasons. Read first can expand to twelve items for cross-layer dependencies. Use `--max-items` for a specific cap.
- The JSON brief and manifest retain their existing structures. Ranking and confidence values can change. Source matching adds local processing time.

## 0.6.0 - TypeScript performance

- Optimized scanning and freshness verification with bounded batches and reusable buffers while retaining full content checks.

## 0.5.0 - Proactive Claude Code policy

- `projnavi init --agent claude` now writes a managed proactive policy block to repo `CLAUDE.md` (creating it if absent), in addition to the project skill — closing the parity gap with the Codex `AGENTS.md` integration. Claude Code loads `CLAUDE.md` every turn, so this makes "run `projnavi guide` before broad work" proactive rather than only reactive on `/projnavi`.
- Added `projnavi init --agent claude --repo-doc` to write only the `CLAUDE.md` policy block without installing the skill, mirroring `--agent codex --repo-doc`.
- The `CLAUDE.md` block is marker-delimited (`<!-- projnavi-agent-claude-policy:start/end -->`), refreshes idempotently, and preserves hand-edited content elsewhere in the file. It is kept intentionally short because it is always-loaded context.

## 0.4.0 - Agent integration and guide precision

- Added `projnavi --version` / `-v`.
- Added `projnavi guide --max-items <n>` and tightened guide ranking so evidence-backed source and test paths win over broad notes in first-pass output.
- Added `projnavi integrate` for adding agent integrations after project init.
- Added Codex global skill installation plus minimal repo `AGENTS.md` policy guidance.
- Added Cursor, OpenCode, generic `--agent-doc <path>`, and generic `--skills-dir <skills-folder>` integration support.
- Made generated agent docs policy-only while keeping full onboarding and benchmark workflows in skill files.
- Stabilized `.projnavi/manifest.json` so repeated onboarding does not churn when tracked content is unchanged.
- Documented the projnavi product boundary for high-entropy tasks versus obvious narrow tasks.

## 0.2.0 - Claude Code project skill

- Added `projnavi init --agent claude` to create a project-scoped Claude Code skill at `.claude/skills/projnavi/SKILL.md`.
- Added a plain `projnavi init` hint that points users to the Codex and Claude agent setup flags.
- Added Claude Code usage docs for `/projnavi onboard`, `/projnavi benchmark`, and `/projnavi <task>`.
- Refreshed the guide benchmark default task now that Claude support is implemented.

## 0.1.1 - Global install fix

- Fixed npm global binary execution when invoked through a symlinked package bin.
- Made built `dist/cli.js` executable during `pnpm build` so npm global installs can run the CLI directly.

## 0.1.0 - MVP

- Added local deterministic `projnavi` CLI with `init`, `onboard`, `guide`, `notes`, and `verify`.
- Added `projnavi init --agent codex` to create project `AGENTS.md` instructions for short prompts such as `projnavi onboard` and `projnavi benchmark`.
- Added human-readable `.projnavi` scaffold: project notes, module notes, flow notes, glossary, claims JSONL, and manifest.
- Added deterministic guide ranking over claims, glossary, notes, paths, tests, evidence, and freshness warnings.
- Added manifest hashing and verify checks for changed or missing evidence.
- Added benchmark workflow and `pnpm benchmark:guide` for comparing dry-run investigation with and without projnavi.
- Added Vitest coverage for parsing, glossary matching, guide output, stale detection, init overwrite behavior, agent instruction generation, and CLI smoke paths.
- Added npm publish metadata.
