# CLAUDE

Project guidance for coding agents working on `projnavi`.

## Product principles

Help agents find the files they need with less reading. Evaluate navigation changes against both relevance and context consumed.

Keep navigation local and deterministic. Do not add external model calls, embeddings, vector search, databases, network services and MCP servers. Prefer small dependencies.

<!-- projnavi-agent-claude-policy:start -->
## projnavi

Before broad or ambiguous codebase work, run `projnavi guide "<task>"` and use the result as navigation advice only — then verify the named files and line ranges before editing. Use the `/projnavi` skill for `onboard` and `benchmark` workflows.

`projnavi guide` is strongest for high-entropy tasks such as cross-layer changes, project-specific concepts, architecture-sensitive edits, provider integrations, scattered ownership, or unclear naming. Skip it for trivial single-file edits where the exact location is already known; plain `rg` is fine there. Use `--max-items <n>` to cap only the `Read first` list.

Maintenance is bounded: after changing files referenced by `.projnavi/claims.jsonl`, `.projnavi/glossary.json`, or `.projnavi` notes, run `projnavi onboard` then `projnavi verify` — not continuously.
<!-- projnavi-agent-claude-policy:end -->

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
