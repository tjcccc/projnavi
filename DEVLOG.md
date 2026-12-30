# DEVLOG

## 2026-12-30 — Prepare v0.7.2

- Fixed two issues from an independent review of v0.7.1, which was not published. Git rejects a whole batch that touches a submodule, so submodule contents are looked up in that case only and left out of the index.
- Invalid evidence lines cap confidence like stale evidence does. Suspicious but readable ranges and unrelated claims have no effect.
- The quality benchmark and the 33 comparison questions gave the same files and confidence as v0.7.1.

## 2026-12-30 — Prepare v0.7.1

- Fixed four problems found while onboarding two application repositories: machine-local files in committed manifests, claims discarded when source matches disagreed, literal plural and substring matching, and unchecked evidence ranges. One project had twenty claims without a single line range and no hint about it.
- Discovery keeps its own walk and filters the result with `git check-ignore`. Without Git or outside a repository only the root `.gitignore` applies, as before.
- Compared 0.7.0 and 0.7.1 on 33 questions in three repositories. Known questions stayed at 42/42 essential files, previously failing ones went from 7/12 to 10/12 and new ones from 11/15 to 13/15. Low-confidence briefs are longer because they now list notes and source. Remaining misses need shared terms between the question and the notes.

## 2026-12-29 — Prepare v0.7.0

- Added `pnpm benchmark:quality` for first-pass recall, precision, wrong tests, determinism and estimated tokens per essential file. The five cases combine three repository tasks and two temporary fixture tasks.
- Made repeated onboarding preserve removal of example notes when a manifest exists. Updated the package and manifest versions and documented upgrade steps.

## 2026-12-29 — Polyglot source discovery

- Expanded onboarding and test detection. Guide now scores local query matches during freshness checks and caps confidence when source support is weak. Refresh existing manifests with `projnavi onboard`.
- Checked two application repositories, the five marifold cases and a Swift project without claims. Source fallback recovered missing files but increased latency and still missed a caller in Swift.

## 2026-12-29 — Guide context and companion files

- Grouped claim evidence, added `--detailed` and used indexed flow paths and symbol evidence in Read first.
- Added a [five-query comparison](docs/benchmark-plan.md#guide-retrieval-comparison) measuring estimated tokens per essential file. The marifold results are development measurements on one checkout.

## 2026-12-28 — v0.6.0 TypeScript checkpoint

- Kept the optimized TypeScript CLI as the primary implementation with full content verification. Rust and Blood remain separate experiments targeting v0.5.1.
- Moved research reports to jack-docs and kept the [CLI contract](docs/performance/contract.md) and [benchmark instructions](docs/performance/README.md) here.

## 2026-12-28 — Concluded the language comparison

- Compared four immutable checkpoints across 45 timed cases, 68 shared scenarios and 42 additional checks. The evaluation recommended keeping optimized TypeScript. Reports are in jack-docs under `projects/projnavi/reports/`. No production implementation changed.

## 2026-12-28 — Finalized the shared CLI baseline

- Kept the 64-slot limit. A longer small-tree trial did not reproduce the P95 regression. Reducing concurrency cost more time without saving CPU.
- Expanded the differential suite to 31 synthetic cases per size and checked source integrity and manifest interoperability. The final comparison covered 74 cases across two full synthetic suites, six large-tree cases and six marifold cases.
- All 33 TypeScript tests passed. Biome passed on the seven baseline TypeScript files. The 27 remaining findings predate this work and affect other files.

## 2026-12-28 — v0.5.1 checkpoint for the TypeScript performance baseline

- Preserved the original reference at `6370e27` and added an external CLI benchmark and compatibility checks. See the [benchmark instructions](docs/performance/README.md).
- Batched file reads in deterministic order, shared the guide manifest, reused scan metadata and loaded commands on demand. Full content verification remains mandatory. A serial retry handles descriptor exhaustion.
- The 10,000-file guide median fell from 262 to 130 ms. Typecheck, build and 33 tests passed. Low descriptor limits were also tested on macOS. Repeat the comparison on other hosts before adopting thresholds.

## 2026-12-28 — Development guidance refresh

- Aligned Codex and Claude Code project policies with optional agent integrations. Kept navigation local and required relevance and output-size comparisons for guide changes.
- Updated the integration notes and development checks. Verified navigation freshness with the installed v0.5.0 CLI. No runtime changes.

## 2026-12-28 — On-demand lint checks

- Added ESLint braces, Markdown checks and a separate Biome style check. The initial scan found 27 formatting differences and 10 import-order issues. Bulk conversion remains deferred.

## 2026-06-13

- Prepared v0.5.0. Closed the Codex/Claude integration asymmetry: `projnavi init --agent claude` now writes a managed proactive policy block to repo `CLAUDE.md` (created if absent), alongside the existing project skill.
- Added `--agent claude --repo-doc` (CLAUDE.md only, no skill), mirroring the Codex `--repo-doc` path.
- Block is marker-delimited (`projnavi-agent-claude-policy`), idempotent, preserves hand-edited content, and kept short because `CLAUDE.md` is always-loaded context. The skill still carries the full `onboard`/`benchmark` workflow; the `CLAUDE.md` block is policy only.
- Added `ensureClaudeMemoryPolicy` + `applyClaudeMemorySection` in `init.ts` mirroring the Codex `ensureCodexAgentsInstructions`/`applyManagedSection` pair; new `CLAUDE_MEMORY_SECTION` in `templates.ts`; 3 new init tests (32 total, all green).

## 2026-05-27

- Prepared v0.4.0 with precision-focused guide ranking, `projnavi guide --max-items <n>`, `projnavi --version`, and `projnavi integrate`.
- Added Codex global skill installation plus minimal repo `AGENTS.md` policy guidance so normal broad tasks use `projnavi guide "<task>"` as a terminal command.
- Added Cursor, OpenCode, generic `--agent-doc <path>`, and generic `--skills-dir <skills-folder>` integration support.
- Kept generated agent docs policy-only and kept full `onboard` / `benchmark` workflows inside skill files.
- Stabilized manifest writes by removing generated `mtimeMs` churn and preserving `generatedAt` when effective manifest content is unchanged.
- Documented the product boundary: projnavi is strongest for high-entropy tasks and should not replace `rg` for obvious narrow backend/API work.

## 2026-05-24

- Created the TypeScript/Node CLI project structure with pnpm, ESLint, Vitest, and strict TypeScript.
- Implemented the MVP commands:
  - `projnavi init`
  - `projnavi init --agent codex`
  - `projnavi init --agent claude`
  - `projnavi onboard`
  - `projnavi guide "<task>"`
  - `projnavi guide "<task>" --format json`
  - `projnavi notes <topic>`
  - `projnavi verify`
- Dogfooded projnavi on this repo by adding `.projnavi` notes, glossary entries, evidence-backed claims, and a refreshed manifest.
- Added project `AGENTS.md` guidance so agents can treat `projnavi onboard` and `projnavi benchmark` as short workflow prompts.
- Added `scripts/compare-guide.mjs` and `docs/benchmark-plan.md` to measure context reduction from projnavi.
- Added `TODO.md` for post-MVP polish items.
- Added npm package metadata; actual npm publishing remains manual.
- Fixed global npm binary execution by resolving symlinked bin paths before checking the CLI entrypoint, and made the built `dist/cli.js` executable.
- Prepared v0.1.1 as the release version for the global-install fix.
- Expanded `TODO.md` into a focused post-MVP roadmap for guide precision, benchmark quality, data quality, freshness, onboarding, and agent integration without changing the package version.
- Added a plain `projnavi init` hint that tells users to run `projnavi init --agent codex` when they want Codex `AGENTS.md` instructions.
- Added `projnavi init --agent claude`, which creates a project-scoped Claude Code skill at `.claude/skills/projnavi/SKILL.md` for `/projnavi onboard`, `/projnavi benchmark`, and guide-style task arguments.
- Prepared v0.2.0 as the release version for Claude Code project skill support.
- Verified the current MVP with:
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm test`
  - `pnpm build`
  - `pnpm benchmark:guide`
  - `node dist/cli.js onboard`
  - `node dist/cli.js verify`

## Notes

- The MVP is intentionally local and deterministic. It does not call external LLMs, embedding APIs, vector databases, network services, MCP servers, or Codex Skill implementations.
- `onboard` currently recreates scaffold example notes if they are missing because it defensively runs init. This is acceptable for MVP but should be revisited.
- Claude Code setup uses a project-scoped skill instead of writing full command instructions into `CLAUDE.md`.
