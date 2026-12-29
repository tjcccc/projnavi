# TODO

Keep navigation local and deterministic. Optimize estimated tokens per essential file while protecting recall and precision.

## v0.7.0 release checklist

- [x] Group evidence, add detailed output and rank indexed companion files.
- [x] Expand language and test discovery and add source fallback with conservative confidence.
- [x] Check missed dependencies and caller coverage across repositories, including a Swift project without claims.
- [x] Preserve removed example notes when onboarding initialized projects.
- [x] Add a [repeatable quality check](docs/benchmark-plan.md#automated-quality-check) and document upgrade steps.
- [ ] Publish the verified package and confirm the installed version and upgrade workflow.

## Next validation

- [ ] Add unseen cross-domain tasks and missed caller cases before further tuning.
- [ ] Measure large-repository latency. Investigate typical queries above 200 ms without sacrificing accuracy.
- [ ] Track at least 90% essential recall, 85% useful first-pass precision and zero high-confidence complete misses.
- [ ] Compare with manual discovery including actual source inspection and record wrong tests and missed scope.

## Improvements driven by observed misses

- [ ] Evaluate lightweight caller and import discovery for dependencies without shared terms.
- [ ] Improve cross-domain ranking, broad-note penalties and test selection where benchmarks demonstrate gaps.
- [ ] Add examples of narrowly scoped and cross-domain claims. Evaluate note lint for weak or missing evidence.
- [ ] Evaluate JSON verification and an onboarding dry run or manifest-only mode for automation.

## Deferred until demand is clear

- [ ] Decide whether repeated agent integration refresh warrants an update command and local installation tracking.
- [ ] Revisit task tags, claim scopes, project-type detection and per-item freshness labels if existing metadata proves insufficient.
- [ ] Consider syntax-aware extraction only if simpler relationship discovery leaves significant misses.

## v1.0 readiness

- [ ] Confirm the quality targets on independent projects and freeze documented CLI and data compatibility expectations.
