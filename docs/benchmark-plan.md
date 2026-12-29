# Benchmark Plan

Use this plan to check whether projnavi is improving the agent workflow over time.

The benchmark compares two dry-run investigation protocols for the same task:

- **Without projnavi**: broad status, file tree, search, and likely source/doc reads.
- **With projnavi**: `projnavi guide "<task>"`, then only the files the guide points to for first-pass inspection.

## Default Task

```text
Add compact guide output with --compact and --max-items support while keeping guide output high precision.
```

This task is intentionally cross-cutting: CLI parsing, guide ranking, output formatting, tests, docs, and agent guidance may all be relevant.

## Run

Build first so `dist/cli.js` is current:

```bash
pnpm build
node scripts/compare-guide.mjs
```

For machine-readable output:

```bash
node scripts/compare-guide.mjs --json
```

To test another task:

```bash
node scripts/compare-guide.mjs "change guide ranking confidence output"
```

## Metrics

The script reports:

- wall time in milliseconds
- number of shell commands
- output bytes
- output lines
- words
- approximate tokens by `bytes / 4`
- output file paths for audit
- reduction percentages for bytes, lines, approximate tokens, and commands

Approximate tokens are not model token accounting. They are a stable proxy for how much terminal/context material the agent would need to process.

## Agent Prompt

When the user says:

```text
projnavi benchmark
```

the agent should treat it as a read-only benchmark request:

```text
Based on the current project, choose a realistic complex codebase task. Do not edit files. Dry-run investigation twice: first without projnavi using normal repo exploration, search, and file reads; then with projnavi by running `projnavi guide "<task>"` and inspecting only the recommended first-pass files. Measure wall time, command count, output bytes, output lines, approximate tokens, and qualitative relevance. Report a professional Markdown table, a compact shareable summary, whether projnavi pointed to the right files, and the caveat that approximate tokens are estimated from output bytes rather than model token accounting.
```

## Review Criteria

For the default task, projnavi should usually:

- reduce approximate tokens by at least 30%
- reduce output lines by at least 25%
- point to `src/commands/guide.ts`, `src/core/guide-ranking.ts`, and `test/guide.test.ts`
- report no stale data warnings
- avoid more than 8 read-first items

If these regress, improve `.projnavi` notes, glossary entries, claims, or guide ranking before adding broader features.

## Interpretation

This benchmark is intentionally small and repeatable. It does not prove global productivity gains. It checks whether projnavi is doing its intended job in this repo:

- save exploration time
- save context tokens
- improve correctness through evidence and freshness checks

## Guide retrieval comparison

Build both revisions with Node 24 and pnpm in separate directories. From the same indexed checkout run each CLI as `node /path/to/dist/cli.js guide "<query>"` five times. Measure median process time and stdout bytes including the final newline. Score only unique Read first paths. Divide total bytes by four and then by the number of essential hits across queries. Count a file once per query. Precision includes useful supporting files. Recall counts only essentials.

The development run used projnavi `5b0975f` and marifold `594b201` with local navigation changes. Keep the same notes and manifest for both runs. Paths below use unambiguous filenames or client names.

| Query | Essential files | Additional relevant files |
| --- | --- | --- |
| Add a new AgentEvent for tool progress and trace the event stream through service SSE, CLI, TUI and Web renderers including contract tests. | AgentEvents.ts, AgentRunner.ts, RunRoutes.ts, CLI agent.ts, eventView.ts, appState.ts, thread.ts, runEvents.ts, AgentEventExamples.ts, agent-events.json, ApiContract.test.ts | TUI core.test.ts, Web thread.test.ts |
| Update AgentEvent contract examples and golden fixture with contract tests | AgentEvents.ts, AgentEventExamples.ts, agent-events.json, ApiContract.test.ts | None |
| Fix Web UI thread reducer applyRunEvent for run card events | runEvents.ts, thread.ts, thread.test.ts | Web API types.ts, followers.ts, runs.ts |
| Fix Scheduler cron tick lastRunAt persistence in ScheduleStore | Scheduler.ts, ScheduleStore.ts | MarifoldRuntime.ts, Schedule.test.ts, CLI schedule.ts |
| Investigate SESSION_BUSY session lease takeover and renewal | SessionLeases.ts, SessionRoutes.ts, client sessionLease.ts, Web and TUI useSessionLease.ts | MarifoldRuntime.ts, AgentRunner.ts, TUI App.tsx and RemoteRuntime.ts |

These are guide-only measurements. Run the separate investigation benchmark above to include follow-up reads. Recheck the file lists against source if the target checkout changes.

## Automated quality check

From a current checkout run `pnpm build`, `node dist/cli.js verify` and `pnpm benchmark:quality`. Refresh stale navigation data before scoring. The script inspects the built CLI on three local tasks and two tasks in a disposable repository without curated claims. It uses JSON paths for scoring and the default text for output bytes. The second text invocation checks for identical output. The reported time covers only the first text call.

The five cases require at least 90% essential recall and 85% precision including allowed supporting files. A complete miss, unexpected suggested test, nondeterministic text or more than 80 estimated tokens per essential hit fails the check. This output limit gives about 20% headroom above the initial 67 tokens per hit. Review file lists when ownership changes. Timing is informational. Use the separate investigation comparison to include source reads and manual search cost.
