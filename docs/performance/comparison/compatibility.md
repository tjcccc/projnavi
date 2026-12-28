# Independent checks

The original TypeScript checkpoint is the comparison target. A match means equal process output, status and normalized file contents. A difference can be as small as an error message. See the [findings](README.md) for impact and the [probe records](../../../scripts/perf/results/phase3/probes.jsonl) for details.

| Probe | Optimized TS | Rust | Blood |
| --- | --- | --- | --- |
| globstar | match | match | match |
| negation | match | diff | diff |
| nested-file | match | match | match |
| case-fold | match | diff | match |
| classes | match | match | diff |
| escaped | match | match | diff |
| space | match | match | match |
| unicode | match | match | diff |
| symlinks | match | match | match |
| permissions-scan | match | diff | diff |
| permissions-verify | diff | diff | diff |
| permissions-claims | diff | diff | diff |
| unreadable-folder | diff | diff | diff |
| directory-instead | diff | diff | diff |
| absent | match | match | diff |
| corrupt-manifest | diff | diff | diff |
| partial-manifest | match | match | diff |
| malformed-claim | match | match | match |
| empty-lines | match | match | diff |
| bad-date | match | diff | diff |
| mixed-terms | match | match | match |
| same-stat | match | match | match |
| delete | match | match | match |
| added-file | match | match | match |
| changed-note | match | match | match |
| large-evidence | match | match | match |
| ties | match | match | diff |
| special-json | match | match | match |
| max-hex | match | diff | diff |
| max-fraction | match | match | match |
| no-task | match | match | match |
| unsupported | match | match | match |
| missing-flag | match | match | match |
| codex | match | match | match |
| claude | match | match | match |
| cursor | match | match | match |
| opencode | match | match | match |
| custom | match | match | match |
| force | match | match | match |
| managed-skill | match | match | match |
| low-fd | match | match | match |
| parallel-readers | match | match | match |
| Matches | 37 | 32 | 26 |
