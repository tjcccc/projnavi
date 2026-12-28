# AGENTS

Project guidance for coding agents working on `projnavi`.

## Product principles

Help agents find the files they need with less reading. Evaluate navigation changes against both relevance and context consumed.

Keep navigation local and deterministic. Do not add external model calls, embeddings, vector search, databases, network services and MCP servers. Prefer small dependencies.

<!-- projnavi-agent-codex:start -->
## projnavi

projnavi is a local navigation layer for coding agents. Humans initialize it; agents use it before broad work.

Use the installed projnavi skill for `projnavi onboard` and `projnavi benchmark` requests when available. Keep this document as policy guidance only.

Before broad or ambiguous codebase work, run this terminal command:

```bash
projnavi guide "<task>"
```

Use guide output as navigation advice only. Verify source files before editing. Skip projnavi for trivial single-file edits where the user already named the exact file and location.

`projnavi guide` works best for high-entropy tasks such as cross-layer changes, frontend/display behavior, project-specific concepts, architecture-sensitive edits, provider integrations, scattered ownership, or unclear naming. It is not meant to replace `rg` for obvious single-slice backend/API tasks. For simple tasks, normal search may be just as efficient; projnavi may still improve relevance, but may not reduce output size. Use `--max-items <n>` when you need to cap only the `Read first` list.

After changing files referenced by `.projnavi/claims.jsonl`, `.projnavi/glossary.json`, or `.projnavi` notes, run:

```bash
projnavi onboard
projnavi verify
```
<!-- projnavi-agent-codex:end -->

## Architecture

- Keep CLI dispatch in `src/cli.ts`, terminal behavior and orchestration in `src/commands/`, and deterministic scanning, ranking and verification in `src/core/`.
- Keep integration text in `src/core/templates.ts` and installation logic in `src/commands/init.ts`. Skills carry workflows. Agent docs carry policy. Navigation must work without an installed skill.

## Development constraints

- Consult `TODO.md` for planned work and recent `DEVLOG.md` entries for decisions. Update them when milestones or priorities change.
- Keep `.projnavi` under version control and update guidance alongside the changes it describes. Keep machine-specific paths out of the manifest.
- Keep repository-specific instructions outside managed blocks so integration refreshes preserve them.

## Quality and compatibility

- Rank evidence-backed source files and relevant tests ahead of broad notes. Preserve stale evidence warnings even when shortening output.
- Preserve existing CLI flags, output contracts and readable `.projnavi` formats unless a breaking change is explicitly requested.
- Keep repeated setup idempotent and preserve user content outside managed sections. Test integration writes in temporary directories.

## Validation

Use Node.js LTS and pnpm for this TypeScript CLI. Start with affected tests, e.g. `pnpm test test/init.test.ts` for integration changes. For shared behavior, run the full checks when practical.

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
node dist/cli.js verify
```

Run `pnpm lint:style` separately for formatting and imports. Keep bulk fixes separate from functional edits.

For ranking, test selection or guide output changes, run `pnpm benchmark:guide` after building. Compare required files found, irrelevant suggestions and output size against the same task before the change. Check relevance manually.
