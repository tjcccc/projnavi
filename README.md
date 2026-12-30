# projnavi

`projnavi` is a local CLI tool for coding agents. It turns human-maintained `.projnavi` project notes, glossary entries, claims, and file freshness metadata into short task briefs.

Humans initialize it once. Agents use it repeatedly.

**Upgrading to 0.7.2?** Run `projnavi onboard` and then `projnavi verify` in each existing project. This removes files that only your machine ignores from the shared manifest and lets the guide search newly supported source files.

For Codex users, the common setup is:

```bash
npm install -g projnavi
cd the-project
projnavi init --agent codex
codex
```

Then ask Codex:

```text
projnavi onboard
```

This initializes `.projnavi` in the project, installs the projnavi Codex skill globally under `~/.codex/skills`, and adds a managed repo `AGENTS.md` policy block so Codex knows when to run the terminal command `projnavi guide "<task>"`. The global skill handles `projnavi onboard` and `projnavi benchmark` requests. To write only the repo `AGENTS.md` policy without installing the global skill, run `projnavi init --agent codex --repo-doc`.

For Claude Code users, use a project skill instead:

```bash
npm install -g projnavi
cd the-project
projnavi init --agent claude
claude
```

Then ask Claude Code:

```text
/projnavi onboard
```

This installs the project skill at `.claude/skills/projnavi/SKILL.md` (supporting `onboard`, `benchmark`, and guide-style task arguments) and writes a short managed projnavi policy block to the repo `CLAUDE.md` (creating it if absent). Because Claude Code loads `CLAUDE.md` every turn, the policy makes "run `projnavi guide` before broad work" proactive, not only reactive on `/projnavi`. To write only the `CLAUDE.md` policy without installing the skill, run `projnavi init --agent claude --repo-doc`.

For Cursor, OpenCode, or other tools, use the integration that matches the agent:

```bash
projnavi init --agent cursor
projnavi init --agent opencode
projnavi integrate --agent-doc AGENTS.md
projnavi integrate --skills-dir .agents/skills
```

To compare first-pass investigation with and without projnavi, ask Codex:

```text
projnavi benchmark
```

or ask Claude Code:

```text
/projnavi benchmark
```

## What It Is Not

`projnavi` is not a code intelligence platform, vector database, MCP server, or AI codebase brain. The CLI is deterministic and local. It does not call external LLMs, embedding APIs, vector databases, or network services.

Its output is navigation advice, not ground truth. Coding agents must verify source files before editing.

## Goals

- Save agent exploration time by pointing to a small, high-precision read-first set.
- Save tokens by avoiding broad, repeated repo scans.
- Improve correctness by attaching claims to evidence and warning when that evidence is stale.

## Workflow

1. A human runs `projnavi init --agent codex` to create `.projnavi`, install the global Codex skill, and add repo `AGENTS.md` policy guidance.
2. Or the human chooses another integration, such as `--agent claude`, `--agent cursor`, `--agent opencode`, `--agent-doc <path>`, or `--skills-dir <skills-folder>`.
3. The human asks the agent `projnavi onboard` in Codex or `/projnavi onboard` in Claude Code.
4. The agent runs `projnavi onboard`, inspects the repo, improves `.projnavi` notes/glossary/claims, runs `projnavi onboard` again, and then runs `projnavi verify`.
5. For future broad tasks, the agent runs `projnavi guide "<task>"` before reading large parts of the repo.
6. `projnavi verify` checks whether evidence or indexed files changed since onboarding and whether evidence line ranges exist. It also lists ranges that look like placeholders.

## Commands

```bash
projnavi --version
projnavi init
projnavi init --agent codex
projnavi init --agent codex --repo-doc
projnavi init --agent claude
projnavi init --agent claude --repo-doc
projnavi init --agent cursor
projnavi init --agent opencode
projnavi integrate --agent codex
projnavi integrate --agent cursor
projnavi integrate --agent opencode
projnavi integrate --agent-doc AGENTS.md
projnavi integrate --skills-dir .agents/skills
projnavi onboard
projnavi guide "get users"
projnavi guide "get users" --format json
projnavi guide "get users" --max-items 5
projnavi guide "get users" --detailed
projnavi notes users
projnavi verify
```

Plain `projnavi init` only creates the `.projnavi` scaffold. Use `projnavi init --agent codex` to install the global Codex skill and repo `AGENTS.md` policy guidance, `projnavi init --agent codex --repo-doc` to update only project `AGENTS.md` guide policy for Codex, `projnavi init --agent claude` to create the Claude Code project skill and a managed repo `CLAUDE.md` policy block (`--agent claude --repo-doc` writes only the `CLAUDE.md` policy), `projnavi init --agent cursor` to create a Cursor project rule, or `projnavi init --agent opencode` to create OpenCode-compatible `AGENTS.md` guidance plus a project skill.

For other coding agents, use `projnavi integrate`. `--agent-doc <path>` adds managed projnavi policy guidance to any agent-readable Markdown file. It does not install full skill workflows into the doc. `--skills-dir <skills-folder>` creates `<skills-folder>/projnavi/SKILL.md` using a generic skill format. Use either one or both depending on what the agent reads; projnavi does not modify unrelated tool configuration.

## Upgrades

After upgrading projnavi, run `projnavi onboard` in each project to refresh `.projnavi/manifest.json`. This also migrates older manifest files into the current stable shape.

To refresh installed agent instructions or skills, rerun the same idempotent integration command you used before, such as `projnavi integrate --agent codex`, `projnavi integrate --agent cursor`, `projnavi integrate --agent-doc AGENTS.md`, or `projnavi integrate --skills-dir .agents/skills`.

`projnavi update` is intentionally not part of this pass. If automatic skill refresh becomes necessary, projnavi should track project-local integration targets separately from user-local global installs; global Codex skill paths are machine-specific and should not be written into the committed manifest.

## Example `.projnavi` Files

`.projnavi/glossary.json`:

```json
{
  "terms": [
    {
      "term": "get users",
      "aliases": ["list users", "users endpoint", "fetch users"],
      "mapsTo": ["UserService", "GET /users"],
      "topics": ["users", "api"],
      "paths": ["src/api/users.ts"],
      "notes": "Use this when the task mentions retrieving users."
    }
  ]
}
```

`.projnavi/claims.jsonl`:

```jsonl
{"id":"claim-users-route-001","type":"route","claim":"GET /users is handled by src/api/users.ts","topics":["users","api"],"keywords":["get users","list users","user endpoint"],"paths":["src/api/users.ts"],"evidence":[{"path":"src/api/users.ts","lines":[1,80],"note":"User route handler"}],"confidence":0.85,"source":"manual","updatedAt":"2026-05-23T00:00:00.000Z"}
```

## Agent Usage

Before broad codebase investigation tasks, a coding agent should run:

```bash
projnavi guide "<user task>"
```

The result should be used as a starting map only. The agent must verify the referenced source files, tests, and evidence before editing.

`projnavi guide` is most useful for high-entropy tasks: cross-layer changes, frontend or display behavior, project-specific concepts, architecture-sensitive edits, provider integrations, scattered ownership, or unclear naming. It is not meant to replace `rg` for obvious single-slice backend/API tasks. For simple tasks, normal search may be just as efficient; projnavi may still improve relevance, but may not reduce output size. For a tighter first pass, use `projnavi guide "<user task>" --max-items <n>` to cap only the `Read first` list.

The default text brief groups evidence by claim and shows up to two claims and two relevant notes. Use `--detailed` for note match reasons and all evidence locations from up to six ranked claims. JSON keeps its existing structure and evidence limits. The default also skips empty warning sections and redundant concepts. Confidence reflects match strength. High confidence requires a claim, fresh guidance, evidence lines that exist, agreement with a top source result and at least 75% coverage of the search terms. A high score cannot establish that every required file was found.

Run `projnavi onboard` again after upgrading to include Python, SQL, HTML, stylesheets, Swift and other newly supported source types. The scanner skips oversized files, common Python caches and everything Git ignores, including through nested and global ignore files. Submodule contents belong to another repository and are left out too. Run onboarding inside the submodule, or name a file in a claim to track it. It warns when explicit evidence falls outside automatic discovery or both claims and glossary terms are absent.

While checking freshness, `guide` looks for up to 32 distinct ASCII search terms in indexed source and test paths and content. It weights rare terms and matching filenames more heavily and groups related templates and tests. Only query matches are kept in memory. The manifest format is unchanged. When source matches disagree with the project notes, the guide lists both at low confidence. Check those files before relying on them. Comments, generated files and similar names can all produce false matches.

Read first usually lists up to eight items. Named symbols can narrow the list. A cross-layer task with indexed companions can expand it to twelve. An explicit `--max-items` overrides the adaptive limit. During onboarding, give flow notes a descriptive title containing the feature and contract or schema name. Write required example, migration and fixture paths in backticks. Link regression tests in claims and name implementation symbols in evidence notes. A unique matching indexed test name is only a hint. Verify the relationship in source.

When a user says:

```text
projnavi onboard
```

the agent should perform the full onboarding workflow:

```text
Run projnavi onboarding for this repo. Execute `projnavi onboard`, inspect the repo, improve the `.projnavi` project notes, module notes, flow notes, glossary, and claims for future guide queries, then run `projnavi onboard` again and `projnavi verify`. Update `AGENTS.md` only if useful. Do not make unrelated code changes.
```

When a user says:

```text
projnavi benchmark
```

the agent should perform a read-only comparison: choose a realistic complex task, dry-run investigation with and without projnavi, and report command count, output size, approximate tokens, relevance, and caveats.

Claude Code users can invoke the generated project skill directly:

```text
/projnavi onboard
/projnavi benchmark
/projnavi <task>
```

## Development

For external CLI timings, fixture generation and differential tests, see the [runtime benchmark](docs/performance/README.md). Python is only needed for these experiments. The separate `pnpm benchmark:guide` command measures investigation cost.

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
node dist/cli.js verify
pnpm benchmark:guide
```

Run `pnpm lint` for ESLint and Markdown checks, including CJK punctuation and spacing. Use `pnpm lint:docs` for Markdown alone. Run `pnpm lint:style` separately to check TypeScript and JavaScript formatting and import order against the Biome baseline.

`pnpm format` and `pnpm format:docs` rewrite files. Review their diffs separately from feature changes.
