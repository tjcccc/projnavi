import type { Manifest } from './schemas.js';

const generic =
  /^(fix|add|new|update|change|investigate|including|with|and|the|for|from|when|after|through|into|how|tests?|regression|field|schema|migration|validation|service|routes?|display|implementation|code)$/;

export function queryTerms(task: string): string[] {
  const words =
    task
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];
  return [...new Set(words.filter((word) => word.length >= 3 && word.length <= 128 && !generic.test(word)))].slice(
    0,
    32,
  );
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
    function collect(text: string) {
      for (const term of terms) {
        if (!found.has(term) && text.includes(term)) {
          found.add(term);
          frequency.set(term, (frequency.get(term) ?? 0) + 1);
        }
      }
    }
    collect(path.toLowerCase());
    return (chunk: Buffer) => {
      if (found.size === terms.length) {
        return;
      }
      // ASCII terms can span reads. Latin-1 preserves byte offsets without splitting multibyte text into replacement characters.
      const text = tail + chunk.toString('latin1').toLowerCase();
      collect(text);
      tail = text.slice(-overlap);
    };
  }

  function rank(): SourceMatch[] {
    const results: SourceMatch[] = [];
    for (const [path, found] of matches) {
      const name = path.split('/').pop()?.toLowerCase() ?? '';
      let score = 0;
      for (const term of found) {
        const weight = Math.log2((files.length + 1) / (frequency.get(term) ?? 1));
        score += weight * (name.includes(term) ? 1.6 : 1);
      }
      // Serialized output often repeats an entire task. Prefer executable sources.
      if (/\.(json|ya?ml)$/.test(name) && !/fixture|config|json|ya?ml/i.test(task)) {
        score *= 0.5;
      }
      const unique = found.size === 1 && [...found].some((term) => frequency.get(term) === 1);
      if (found.size >= 2 || unique || score >= 4 || terms.some((term) => name.includes(term))) {
        results.push({ path, score, terms: [...found] });
      }
    }
    return results.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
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
      score >= top * 0.75 && terms.filter((term) => path.split('/').pop()?.toLowerCase().includes(term)).length >= 2,
  );
  for (const file of named) {
    stems.add(stem(file.path));
  }
  const candidates = sources.filter(({ path, score, terms }) => {
    const name = path.split('/').pop()?.toLowerCase() ?? '';
    if (fallback) {
      const namedTerm = terms.some((term) => name.includes(term));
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
