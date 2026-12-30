import type { Manifest } from './schemas.js';
import { foldPlural, isTestPath } from './search.js';

const generic =
  /^(fix|add|new|update|change|investigate|including|with|and|the|for|from|when|after|through|into|how|tests?|regression|field|schema|migration|validation|service|routes?|display|implementation|code)$/;

export function queryTerms(task: string): string[] {
  const words =
    task
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];
  const terms = words.filter((word) => word.length >= 3 && word.length <= 128 && !generic.test(word));
  return [...new Set(terms.map(foldPlural))].slice(0, 32);
}

const letter = /[a-z]/i;
const lower = /[a-z]/;
const upper = /[A-Z]/;

function startsWord(text: string, at: number): boolean {
  const before = text[at - 1] ?? '';
  const first = text[at] ?? '';
  return !letter.test(before) || (upper.test(first) && (lower.test(before) || lower.test(text[at + 1] ?? '')));
}

function endsWord(text: string, end: number): boolean {
  const next = text[end] ?? '';
  return (
    !letter.test(next) || (upper.test(next) && (lower.test(text[end - 1] ?? '') || lower.test(text[end + 1] ?? '')))
  );
}

/**
 * Whether text contains a lowercase term. Terms of three characters must be a whole word or camelCase part, so FAS
 * matches isFas and FASScope but not breakfast. For partial text, matches touching a cut edge wait for more context.
 */
export function containsTerm(text: string, term: string, edges = { start: true, end: true }): boolean {
  return containsTermIn(text, text.toLowerCase(), term, edges);
}

function containsTermIn(text: string, lowered: string, term: string, edges: { start: boolean; end: boolean }): boolean {
  if (term.length > 3) {
    return lowered.includes(term);
  }
  for (let at = lowered.indexOf(term); at !== -1; at = lowered.indexOf(term, at + 1)) {
    const end = at + term.length;
    // Judging the end can take a plural s and two following characters.
    if ((at === 0 && !edges.start) || (end + 3 > text.length && !edges.end)) {
      continue;
    }
    if (startsWord(text, at) && (endsWord(text, end) || (lowered[end] === 's' && endsWord(text, end + 1)))) {
      return true;
    }
  }
  return false;
}

export interface SourceMatch {
  path: string;
  score: number;
  terms: string[];
}

// Read only the bytes already being hashed. Keep matched query terms, never source text.
export function sourceSearch(task: string, manifest: Manifest | null) {
  const terms = queryTerms(task);
  const matches = new Map<string, Set<string>>();
  const frequency = new Map<string, number>();
  const endings: Array<() => void> = [];
  const files = Object.entries(manifest?.files ?? {}).filter(
    ([, entry]) => entry.category === 'source' || entry.category === 'test',
  );
  const searchable = new Set(files.map(([path]) => path));
  const overlap = Math.max(1, ...terms.map((word) => word.length));

  function inspect(path: string) {
    if (!terms.length || !searchable.has(path)) {
      return undefined;
    }
    const found = new Set<string>();
    matches.set(path, found);
    let tail = '';
    let start = true;
    function collect(text: string, edges = { start: true, end: true }) {
      const lowered = text.toLowerCase();
      for (const term of terms) {
        if (!found.has(term) && containsTermIn(text, lowered, term, edges)) {
          found.add(term);
          frequency.set(term, (frequency.get(term) ?? 0) + 1);
        }
      }
    }
    collect(path);
    endings.push(() => collect(tail, { start, end: true }));
    return (chunk: Buffer) => {
      if (found.size === terms.length) {
        return;
      }
      // ASCII terms can span reads. Latin-1 preserves byte offsets without splitting multibyte text into replacement characters.
      const text = tail + chunk.toString('latin1');
      collect(text, { start, end: false });
      // Keep one character before a pending term and the characters needed to judge its end.
      const keep = overlap + 4;
      start &&= text.length <= keep;
      tail = text.slice(-keep);
    };
  }

  function rank(): SourceMatch[] {
    for (const finish of endings.splice(0)) {
      finish();
    }
    const results: SourceMatch[] = [];
    for (const [path, found] of matches) {
      const name = path.split('/').pop() ?? '';
      let score = 0;
      for (const term of found) {
        const weight = Math.log2((files.length + 1) / (frequency.get(term) ?? 1));
        score += weight * (containsTerm(name, term) ? 1.6 : 1);
      }
      // Serialized output often repeats an entire task. Prefer executable sources.
      if (/\.(json|ya?ml)$/i.test(name) && !/fixture|config|json|ya?ml/i.test(task)) {
        score *= 0.5;
      }
      const unique = found.size === 1 && [...found].some((term) => frequency.get(term) === 1);
      if (found.size >= 2 || unique || score >= 4 || terms.some((term) => containsTerm(name, term))) {
        results.push({ path, score, terms: [...found] });
      }
    }
    return results.sort(
      (a, b) =>
        b.score - a.score || Number(isTestPath(a.path)) - Number(isTestPath(b.path)) || a.path.localeCompare(b.path),
    );
  }

  return { inspect, rank };
}

function stem(path: string): string {
  return path.replace(/\.(?:spec\.|test\.)?[^./]+$/, '');
}

export function sourceCandidates(sources: SourceMatch[], curated: string[], task: string) {
  const top = sources[0]?.score ?? 0;
  const agreement = sources.slice(0, 4).some(({ path }) => curated.includes(path));
  const fallback = !agreement && ((sources[0]?.terms.length ?? 0) >= 2 || (!curated.length && top > 0));
  const stems = new Set(curated.map(stem));
  const named = sources.filter(
    ({ path, score, terms }) =>
      score >= top * 0.75 && terms.filter((term) => containsTerm(path.split('/').pop() ?? '', term)).length >= 2,
  );
  for (const file of named) {
    stems.add(stem(file.path));
  }
  const candidates = sources.filter(({ path, score, terms }) => {
    const name = path.split('/').pop()?.toLowerCase() ?? '';
    if (fallback) {
      const namedTerm = terms.some((term) => containsTerm(path.split('/').pop() ?? '', term));
      return (
        (score >= top * 0.4 && terms.length >= 3 && namedTerm) ||
        (score >= top * 0.75 && (namedTerm || terms.length >= (sources[0]?.terms.length ?? 0)))
      );
    }
    if (!curated.includes(path)) {
      if (/\.(css|scss|sass|less)$/.test(name) && !/style|layout|css|theme|color/i.test(task)) {
        return false;
      }
      if (name.endsWith('.html') && !/display|render|template|html|view|page|layout|style/i.test(task)) {
        return false;
      }
    }
    return stems.has(stem(path)) && score >= top * 0.4;
  });
  return { agreement, fallback, candidates };
}
