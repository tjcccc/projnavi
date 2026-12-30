import { queryTerms, sourceCandidates, type SourceMatch } from "./source-matches.js";
import type { Claim, Glossary, GlossaryTerm, Manifest } from "./schemas.js";
import type { NoteDoc } from "./notes.js";
import type { VerifyReport } from "./verify.js";
import { exactPhraseMatch, isTestPath, tokenize, tokenOverlapScore, uniqueStrings } from "./search.js";

export interface ReadFirstItem {
  path: string;
  reason: string;
  kind: "file" | "note";
}

export interface BriefEvidence {
  claimId: string;
  claim: string;
  source: Claim["source"];
  confidence: number;
  path?: string;
  lines?: [number, number];
  note?: string;
}

export interface TaskBrief {
  task: string;
  confidence: {
    label: "none" | "low" | "medium" | "high";
    score: number;
  };
  readFirst: ReadFirstItem[];
  relevantNotes: Array<{ path: string; title: string; reason: string }>;
  relevantConcepts: string[];
  suggestedTests: string[];
  warnings: string[];
  staleDataWarnings: string[];
  evidence: BriefEvidence[];
  disclaimer: string;
}

interface RankedClaim {
  claim: Claim;
  score: number;
  reasons: string[];
}

interface RankedGlossaryTerm {
  term: GlossaryTerm;
  score: number;
  reasons: string[];
}

interface RankedNote {
  note: NoteDoc;
  score: number;
  reasons: string[];
}

const DISCLAIMER =
  "This task brief is navigation advice, not ground truth. Verify source files and tests before editing.";

export function buildTaskBrief(input: {
  task: string;
  claims: Claim[];
  glossary: Glossary;
  notes: NoteDoc[];
  manifest: Manifest | null;
  verifyReport: VerifyReport;
  parserWarnings: string[];
  maxItems?: number;
  detailed?: boolean;
  sources?: SourceMatch[];
}): TaskBrief {
  const words = tokenize(input.task);
  const meaningful = words.filter((word) => !/^(the|for|and|with|through|including|to|in|of|on|an|new|add|fix|update|investigate)$/.test(word));
  const tokens = meaningful.length ? meaningful : words;
  const matches = rankClaims(input.task, tokens, input.claims, input.verifyReport);
  const rankedTerms = rankGlossaryTerms(input.task, tokens, input.glossary);
  const rankedNotes = rankNotes(input.task, tokens, input.notes);
  const warningMatches = input.verifyReport.staleClaims.length && tokens !== words
    ? matches.concat(rankClaims(input.task, words, input.claims, input.verifyReport))
    : matches;
  const staleDataWarnings = buildStaleWarnings(input.verifyReport, warningMatches);
  // Keep freshness warnings even for claims omitted from the brief.
  const threshold = (matches[0]?.score ?? 0) * 0.5;
  const rankedClaims = matches.filter(({ score, reasons }) =>
    score >= threshold || reasons.includes("exact phrase in keyword")
  );
  const warnings = [...input.parserWarnings];

  if (!input.verifyReport.manifestFound) {
    staleDataWarnings.push("manifest.json was not found. Run `projnavi onboard` before trusting freshness signals.");
  }

  const missing = new Set(input.verifyReport.missingFiles.map((issue) => issue.path));
  const sources = (input.sources ?? []).filter((source) => !missing.has(source.path));
  const curated = buildReadFirst(
    rankedClaims, rankedTerms, rankedNotes, input.task, tokens, input.manifest,
    input.maxItems && input.maxItems > 8 ? input.maxItems : undefined
  );
  const { agreement, fallback, candidates } = sourceCandidates(sources, curated.map((item) => item.path), input.task);
  const hasCompanions = curated.some((item) => item.reason.startsWith(".projnavi/flows/"));
  const useFallback = fallback && !hasCompanions;
  // When the notes and the source disagree, either can be right. Show both.
  const documented = useFallback ? documentedFiles(rankedClaims, rankedTerms, sources) : [];
  const conflict = documented.length > 0;
  const sourceOnly = useFallback && !conflict;
  const selected = hasCompanions ? curated : mergeSources(curated, candidates, sourceOnly, input.maxItems, documented);
  const readFirst = selected.slice(0, input.maxItems);
  const supported = sourceOnly ? [] : rankedClaims;
  const relatedTests = selected.map((item) => item.path).filter(isTestPath);
  const suggestedTests = uniqueStrings([
    ...relatedTests, ...buildSuggestedTests(input.task, tokens, supported, relatedTests.length ? null : input.manifest)
  ]).slice(0, 5);
  const relevantConcepts = sourceOnly ? [] : buildRelevantConcepts(rankedClaims, rankedTerms);
  const evidence = buildEvidence(supported, input.detailed);
  const paths = new Set(selected.map((item) => item.path));
  const hits = sources.filter((source) => paths.has(source.path));
  const covered = new Set(hits.flatMap((hit) => hit.terms)).size;
  const coverage = covered / Math.max(1, queryTerms(input.task).length);
  const matchedClaims = new Set(supported.map(({ claim }) => claim.id));
  const invalidRanges = input.verifyReport.invalidRanges.filter((issue) => matchedClaims.has(issue.claimId));
  // Evidence that is stale or points at nothing cannot back high confidence. The files stay useful.
  const unreliable = staleDataWarnings.length > 0 || invalidRanges.length > 0;
  const confidence = buildConfidence(rankedClaims, rankedTerms, rankedNotes, {
    agreement, coverage, fallback: useFallback, unreliable
  });
  if (!readFirst.length) {
    warnings.push("No high-precision projnavi matches found for this task.");
  } else if (conflict) {
    warnings.push("Source matches and project notes point to different files. Check both before editing.");
  } else if (useFallback) {
    warnings.push("Source matches only. Check ownership and add missing claims during onboarding.");
  }

  warnings.push(...invalidRanges.map((issue) => issue.message));

  return {
    task: input.task,
    confidence,
    readFirst,
    relevantNotes: (sourceOnly ? [] : rankedNotes).slice(0, 5).map((ranked) => ({
      path: ranked.note.path,
      title: ranked.note.title,
      reason: ranked.reasons.join("; ")
    })),
    relevantConcepts,
    suggestedTests,
    warnings,
    staleDataWarnings,
    evidence,
    disclaimer: DISCLAIMER
  };
}

// Files named by matching claims or terms, best source match first. Files without one keep the author's order.
function documentedFiles(claims: RankedClaim[], terms: RankedGlossaryTerm[], sources: SourceMatch[]): ReadFirstItem[] {
  const scores = new Map(sources.map(({ path, score }) => [path, score]));
  const items = [
    ...claims.slice(0, 8).flatMap(({ claim }) =>
      uniqueStrings([...claim.paths, ...claim.evidence.map((item) => item.path)])
        .map((path): ReadFirstItem => ({ path, kind: "file", reason: `supports ${claim.id}` }))),
    ...terms.slice(0, 5).flatMap(({ term }) =>
      term.paths.map((path): ReadFirstItem => ({ path, kind: "file", reason: `mapped from glossary term ${term.term}` })))
  ];
  return items
    .filter((item, index) => items.findIndex((other) => other.path === item.path) === index)
    .sort((a, b) => (scores.get(b.path) ?? 0) - (scores.get(a.path) ?? 0));
}

function mergeSources(curated: ReadFirstItem[], candidates: SourceMatch[], fallback: boolean, maxItems?: number, documented: ReadFirstItem[] = []) {
  const files = candidates.map(({ path }): ReadFirstItem => ({ path, kind: "file", reason: "source match" }));
  if (fallback) {
    return files.slice(0, maxItems ?? 8);
  }
  if (documented.length) {
    const seen = new Set<string>();
    return Array.from({ length: Math.max(files.length, documented.length) }, (_, index) => [files[index], documented[index]])
      .flat()
      .filter((item): item is ReadFirstItem => item !== undefined && !seen.has(item.path) && Boolean(seen.add(item.path)))
      .slice(0, maxItems ?? 8);
  }
  if (!files.length) {
    return curated;
  }
  const paths = new Set(files.map((file) => file.path));
  const additions = files.filter((file) => !curated.some((item) => item.path === file.path));
  if (!additions.length && curated.length <= 4) {
    return curated;
  }
  const seen = new Set<string>();
  const retained = curated.filter((item) => {
    const first = !seen.has(item.reason);
    seen.add(item.reason);
    return paths.has(item.path) || item.reason === curated[0]?.reason || (first && item.reason.startsWith("supports "));
  });
  const direct = retained.filter((item) => paths.has(item.path));
  const supporting = retained.filter((item) => !paths.has(item.path));
  return [...direct, ...additions, ...supporting].slice(0, maxItems ?? 8);
}

function rankClaims(task: string, tokens: string[], claims: Claim[], verifyReport: VerifyReport): RankedClaim[] {
  const staleClaims = new Set(verifyReport.staleClaims);

  return claims
    .map((claim) => {
      let score = 0;
      const reasons: string[] = [];

      if (exactPhraseMatch(claim.claim, task)) {
        score += 8;
        reasons.push("exact phrase in claim");
      }

      const keywordText = claim.keywords.join(" ");
      if (claim.keywords.some((keyword) => exactPhraseMatch(keyword, task) || exactPhraseMatch(task, keyword))) {
        score += 10;
        reasons.push("exact phrase in keyword");
      }

      const topicText = claim.topics.join(" ");
      if (claim.topics.some((topic) => exactPhraseMatch(topic, task) || exactPhraseMatch(task, topic))) {
        score += 6;
        reasons.push("topic match");
      }

      const claimTokens = tokenOverlapScore(claim.claim, tokens, 2);
      const keywordTokens = tokenOverlapScore(keywordText, tokens, 3);
      const topicTokens = tokenOverlapScore(topicText, tokens, 3);
      const pathTokens = tokenOverlapScore(claim.paths.join(" "), tokens, 2);
      score += claimTokens.score + keywordTokens.score + topicTokens.score + pathTokens.score;

      const matchedTokens = uniqueStrings([
        ...claimTokens.matches,
        ...keywordTokens.matches,
        ...topicTokens.matches,
        ...pathTokens.matches
      ]);

      if (matchedTokens.length > 0) {
        reasons.push(`matched tokens: ${matchedTokens.join(", ")}`);
      }

      score *= 0.5 + claim.confidence * 0.5;

      if (staleClaims.has(claim.id)) {
        score *= 0.25;
        reasons.push("stale evidence penalty");
      }

      return { claim, score, reasons };
    })
    .filter((ranked) => isStrongEnough(ranked.score, tokens, ranked.reasons))
    .sort((a, b) => b.score - a.score || a.claim.id.localeCompare(b.claim.id));
}

function rankGlossaryTerms(task: string, tokens: string[], glossary: Glossary): RankedGlossaryTerm[] {
  return glossary.terms
    .map((term) => {
      let score = 0;
      const reasons: string[] = [];
      const aliases = term.aliases.join(" ");
      const topics = term.topics.join(" ");
      const mapsTo = term.mapsTo.join(" ");

      if (exactPhraseMatch(term.term, task) || exactPhraseMatch(task, term.term)) {
        score += 10;
        reasons.push("exact phrase in glossary term");
      }

      if (term.aliases.some((alias) => exactPhraseMatch(alias, task) || exactPhraseMatch(task, alias))) {
        score += 10;
        reasons.push("exact phrase in glossary alias");
      }

      if (term.topics.some((topic) => exactPhraseMatch(topic, task) || exactPhraseMatch(task, topic))) {
        score += 5;
        reasons.push("glossary topic match");
      }

      const termTokens = tokenOverlapScore(term.term, tokens, 3);
      const aliasTokens = tokenOverlapScore(aliases, tokens, 3);
      const topicTokens = tokenOverlapScore(topics, tokens, 2);
      const mapsToTokens = tokenOverlapScore(mapsTo, tokens, 1);
      const pathTokens = tokenOverlapScore(term.paths.join(" "), tokens, 2);
      score += termTokens.score + aliasTokens.score + topicTokens.score + mapsToTokens.score + pathTokens.score;

      const matchedTokens = uniqueStrings([
        ...termTokens.matches,
        ...aliasTokens.matches,
        ...topicTokens.matches,
        ...mapsToTokens.matches,
        ...pathTokens.matches
      ]);

      if (matchedTokens.length > 0) {
        reasons.push(`matched tokens: ${matchedTokens.join(", ")}`);
      }

      return { term, score, reasons };
    })
    .filter((ranked) => isStrongEnough(ranked.score, tokens, ranked.reasons))
    .sort((a, b) => b.score - a.score || a.term.term.localeCompare(b.term.term));
}

function rankNotes(task: string, tokens: string[], notes: NoteDoc[]): RankedNote[] {
  return notes
    .map((note) => {
      let score = 0;
      const reasons: string[] = [];

      if (exactPhraseMatch(note.title, task) || exactPhraseMatch(task, note.title)) {
        score += 7;
        reasons.push("exact phrase in note title");
      }

      if (exactPhraseMatch(note.body, task)) {
        score += 4;
        reasons.push("exact phrase in note body");
      }

      const titleTokens = tokenOverlapScore(note.title, tokens, 3);
      const bodyTokens = tokenOverlapScore(note.body, tokens, 0.75);
      score += titleTokens.score + bodyTokens.score;

      const matchedTokens = uniqueStrings([...titleTokens.matches, ...bodyTokens.matches]);
      if (matchedTokens.length > 0) {
        reasons.push(`matched tokens: ${matchedTokens.join(", ")}`);
      }

      return { note, score, reasons };
    })
    .filter((ranked) => isStrongEnough(ranked.score, tokens, ranked.reasons))
    .sort((a, b) => b.score - a.score || a.note.path.localeCompare(b.note.path));
}

function isStrongEnough(score: number, tokens: string[], reasons: string[]): boolean {
  const hasExact = reasons.some((reason) => reason.includes("exact phrase"));
  if (hasExact) {
    return score >= 4;
  }

  const matchedTokenReason = reasons.find((reason) => reason.startsWith("matched tokens:"));
  const matchedTokenCount = matchedTokenReason ? matchedTokenReason.split(":")[1]?.split(",").length ?? 0 : 0;
  if (tokens.length <= 1) {
    return score >= 3;
  }

  return score >= 6 && matchedTokenCount >= 2;
}

function findCompanions(tokens: string[], notes: RankedNote[], manifest: Manifest | null) {
  const intent = tokens.filter((word) => /^(contract|schema|migration|fixture|example)s?$/.test(word));
  if (!manifest || !intent.length) {
    return [];
  }

  const flow = notes.find(({ note }) =>
    note.kind === "flow" && tokenOverlapScore(note.title, tokens, 1).score >= 2
  )?.note;
  if (!flow) {
    return [];
  }

  const paths = Array.from(flow.body.matchAll(/`([^`\n]+)`/g), (match) => match[1] ?? "")
    .filter((path) => Object.hasOwn(manifest.files, path) &&
      (/examples?|fixtures?|schemas?|migrations?|golden/i.test(path) || /\.(json|ya?ml|sql)$/.test(path)));
  if (!paths.length) {
    return [];
  }

  const companions = uniqueStrings(paths).slice(0, 3).map((path) => ({
    path, reason: flow.path, priority: 0
  }));
  const title = tokenize(flow.title);
  const tests = manifest.inventory.tests.filter((path) => {
    const name = path.split("/").pop() ?? "";
    const parts = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/);
    return intent.some((word) => title.includes(word) && parts.includes(word.replace(/s$/, "")));
  });
  if (tests.length === 1 && tests[0]) {
    companions.push({ path: tests[0], reason: "indexed test name match", priority: 0 });
  }
  return companions;
}

function buildReadFirst(
  rankedClaims: RankedClaim[],
  rankedTerms: RankedGlossaryTerm[],
  rankedNotes: RankedNote[],
  task: string,
  tokens: string[],
  manifest: Manifest | null,
  maxItems?: number
): ReadFirstItem[] {
  const items: ReadFirstItem[] = [];
  const topClaimScore = rankedClaims[0]?.score ?? 0;
  const taskSpecificNotes = rankedNotes.filter((ranked) => isTaskSpecificNote(ranked, topClaimScore));
  const leadingNotes = taskSpecificNotes.filter((ranked) => ranked.score > topClaimScore * 1.25);
  const supportingNotes = taskSpecificNotes.filter((ranked) => !leadingNotes.includes(ranked));

  for (const ranked of leadingNotes.slice(0, 2)) {
    items.push({ path: ranked.note.path, reason: ranked.reasons.join("; "), kind: "note" });
  }

  const companions = findCompanions(tokens, rankedNotes, manifest);
  const symbols = tokenize((task.match(/\b\w*[a-z][A-Z]\w*/g) ?? []).join(" "));
  const batches = rankedClaims.slice(0, 8).map(({ claim }) => {
    const paths = uniqueStrings([...claim.paths, ...claim.evidence.map((item) => item.path)]);
    return paths.map((path) => {
      const evidence = claim.evidence.find((item) => item.path === path);
      const note = evidence?.note ?? "";
      const direct = tokenOverlapScore(note, symbols, 1).score;
      const specific = !symbols.length && tokenOverlapScore(note, tokens, 1).score >= 2;
      const name = path.split("/").pop()?.split(".")[0] ?? "";
      const named = tokens.includes(name.toLowerCase());
      const priority = direct * 2 + Number(named) + Number(specific || (evidence !== undefined && companions.length > 0));
      return { path, reason: `supports ${claim.id}`, priority };
    }).sort((a, b) => b.priority - a.priority);
  });
  // Stable ties preserve the author's order. Reserve space for explicit dependencies.
  const files = batches.flat();
  const primary = batches[0] ?? [];
  const layerMatches = primary.some(({ path }) => !isTestPath(path) &&
    path.split("/").slice(0, -1).some((dir) => tokens.includes(dir.toLowerCase()))
  );
  const focused = primary.filter(({ priority }) => priority > 0);
  let defaultLimit = 8;
  if (companions.length) {
    defaultLimit = layerMatches ? 12 : 1 + companions.length;
  } else if (symbols.length && focused.length >= 2) {
    defaultLimit = Math.min(8, focused.length);
  }
  const limit = maxItems ?? defaultLimit;
  // Give another strongly matched concept a slot before a long first claim fills the list.
  const secondary = batches[1]?.find((item) => !primary.some((first) => first.path === item.path));
  if (secondary && primary.length >= limit && limit > 1 && !companions.length &&
      (rankedClaims[1]?.score ?? 0) >= topClaimScore * 0.8) {
    files.splice(limit - 1, 0, secondary);
  }
  files.splice(1, 0, ...companions);
  for (const { path, reason } of files) {
    items.push({ path, reason, kind: "file" });
  }

  for (const ranked of rankedTerms.slice(0, 5)) {
    for (const path of ranked.term.paths) {
      items.push({ path, reason: `mapped from glossary term ${ranked.term.term}`, kind: "file" });
    }
  }

  if (items.some((item) => item.kind === "file")) {
    for (const ranked of supportingNotes.slice(0, 2)) {
      items.push({ path: ranked.note.path, reason: ranked.reasons.join("; "), kind: "note" });
    }
  } else {
    for (const ranked of rankedNotes.slice(0, 4)) {
      items.push({ path: ranked.note.path, reason: ranked.reasons.join("; "), kind: "note" });
    }
  }

  const seen = new Set<string>();
  return items
    .filter((item) => {
      if (seen.has(item.path)) {
        return false;
      }

      seen.add(item.path);
      return true;
    })
    .slice(0, limit);
}

function isTaskSpecificNote(ranked: RankedNote, topClaimScore: number): boolean {
  const hasExactTitleMatch = ranked.reasons.some((reason) => reason === "exact phrase in note title");
  const hasExactBodyMatch = ranked.reasons.some((reason) => reason === "exact phrase in note body");

  if (hasExactTitleMatch) {
    return topClaimScore === 0 || ranked.score >= topClaimScore * 0.75;
  }

  return hasExactBodyMatch && (topClaimScore === 0 || ranked.score > topClaimScore);
}

function buildSuggestedTests(
  task: string,
  tokens: string[],
  rankedClaims: RankedClaim[],
  manifest: Manifest | null
): string[] {
  const tests: string[] = [];

  for (const ranked of rankedClaims) {
    if (ranked.claim.type === "test") {
      tests.push(...ranked.claim.paths);
    }

    tests.push(...ranked.claim.paths.filter(isTestPath));
    tests.push(...ranked.claim.evidence.map((item) => item.path).filter(isTestPath));
  }

  if (manifest) {
    const rankedTests = manifest.inventory.tests
      .map((testPath) => {
        let score = exactPhraseMatch(testPath, task) ? 5 : 0;
        score += tokenOverlapScore(testPath, tokens, 2).score;
        return { testPath, score };
      })
      .filter((item) => item.score >= 2)
      .sort((a, b) => b.score - a.score || a.testPath.localeCompare(b.testPath))
      .map((item) => item.testPath);

    tests.push(...rankedTests);
  }

  return uniqueStrings(tests).slice(0, 5);
}

function buildRelevantConcepts(rankedClaims: RankedClaim[], rankedTerms: RankedGlossaryTerm[]): string[] {
  const concepts: string[] = [];

  for (const ranked of rankedTerms.slice(0, 6)) {
    concepts.push(ranked.term.term, ...ranked.term.mapsTo, ...ranked.term.topics);
  }

  for (const ranked of rankedClaims.slice(0, 6)) {
    concepts.push(...ranked.claim.topics);
  }

  return uniqueStrings(concepts.filter((concept) => concept.trim().length > 0)).slice(0, 8);
}

function buildEvidence(rankedClaims: RankedClaim[], detailed = false): BriefEvidence[] {
  const evidence: BriefEvidence[] = [];

  for (const ranked of rankedClaims.slice(0, 6)) {
    if (ranked.claim.evidence.length === 0) {
      evidence.push({
        claimId: ranked.claim.id,
        claim: ranked.claim.claim,
        source: ranked.claim.source,
        confidence: ranked.claim.confidence
      });
      continue;
    }

    for (const item of detailed ? ranked.claim.evidence : ranked.claim.evidence.slice(0, 2)) {
      evidence.push({
        claimId: ranked.claim.id,
        claim: ranked.claim.claim,
        source: ranked.claim.source,
        confidence: ranked.claim.confidence,
        path: item.path,
        ...(item.lines ? { lines: item.lines } : {}),
        ...(item.note ? { note: item.note } : {})
      });
    }
  }

  return detailed ? evidence : evidence.slice(0, 8);
}

function buildConfidence(
  rankedClaims: RankedClaim[],
  rankedTerms: RankedGlossaryTerm[],
  rankedNotes: RankedNote[],
  signals: { agreement: boolean; coverage: number; fallback: boolean; unreliable: boolean }
): TaskBrief["confidence"] {
  const { agreement, coverage, fallback, unreliable } = signals;
  const topScore = Math.max(
    rankedClaims[0]?.score ?? 0,
    rankedTerms[0]?.score ?? 0,
    rankedNotes[0]?.score ?? 0
  );

  if (fallback) {
    return { label: "low", score: 0.4 };
  }
  if (topScore <= 0) {
    return { label: "none", score: 0 };
  }

  const claimConfidence = rankedClaims[0]?.claim.confidence ?? 0.65;
  const cap = unreliable || !agreement || coverage < 0.75 || !rankedClaims.length ? 0.69 : 0.95;
  const score = Math.min(cap, Math.round(((topScore / 24) * 0.65 + claimConfidence * 0.35) * 100) / 100);
  const label = score >= 0.75 ? "high" : score >= 0.5 ? "medium" : "low";
  return { label, score };
}

function buildStaleWarnings(verifyReport: VerifyReport, rankedClaims: RankedClaim[]): string[] {
  const relevantClaimIds = new Set(rankedClaims.map((ranked) => ranked.claim.id));
  const warnings: string[] = [];

  for (const issue of [...verifyReport.changedFiles, ...verifyReport.missingFiles, ...verifyReport.untrackedFiles]) {
    if (issue.claims.length === 0 || issue.claims.some((claimId) => relevantClaimIds.has(claimId))) {
      warnings.push(issue.message);
    }
  }

  return uniqueStrings(warnings);
}

export function formatBriefMarkdown(brief: TaskBrief, detailed = false): string {
  const concepts = detailed ? brief.relevantConcepts : brief.relevantConcepts.filter((term) =>
    !brief.readFirst.some((item) => item.path === term) &&
    (/[a-z][A-Z]/.test(term) || !exactPhraseMatch(brief.task, term))
  );
  const groups = new Map<string, { summary: string; locations: string[] }>();
  for (const item of brief.evidence) {
    let group = groups.get(item.claimId);
    if (!group) {
      if (!detailed && groups.size >= 2) {
        break;
      }
      const summary = `${item.claimId} (${item.source}, ${item.confidence.toFixed(2)}) - ${item.claim}`;
      group = { summary, locations: [] };
      groups.set(item.claimId, group);
    }
    if (item.path) {
      group.locations.push(item.path + (item.lines ? `:${item.lines.join("-")}` : ""));
    }
  }
  return [
    `Task: ${brief.task}`,
    `Confidence: ${brief.confidence.label} (${brief.confidence.score.toFixed(2)}) — match strength only`,
    "",
    formatList("Read first", brief.readFirst.map((item) => `${item.path} - ${item.reason}`)),
    formatList("Relevant notes", brief.relevantNotes.slice(0, detailed ? 5 : 2).map((note) => detailed ? `${note.path} - ${note.title}; ${note.reason}` : note.path)),
    formatList("Relevant concepts", concepts),
    formatList("Suggested tests", brief.suggestedTests),
    detailed || brief.warnings.length ? formatList("Warnings", brief.warnings) : "",
    detailed || brief.staleDataWarnings.length ? formatList("Stale data warnings", brief.staleDataWarnings) : "",
    formatList("Evidence", [...groups.values()].map(({ summary, locations }) =>
      [summary, ...uniqueStrings(locations)].join("\n  ")
    )),
    "",
    brief.disclaimer
  ]
    .filter((section) => section.length > 0)
    .join("\n");
}

function formatList(title: string, values: string[]): string {
  if (values.length === 0) {
    return `${title}:\n- none`;
  }

  return `${title}:\n${values.map((value) => `- ${value}`).join("\n")}`;
}
