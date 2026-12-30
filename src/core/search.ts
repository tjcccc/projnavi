const TOKEN_PATTERN = /[a-z0-9][a-z0-9_/-]*/gi;

export function normalizeText(value: string): string {
  return value.toLowerCase();
}

export function tokenize(value: string): string[] {
  const tokens = value.toLowerCase().match(TOKEN_PATTERN) ?? [];
  return [...new Set(tokens.filter((token) => token.length > 1))];
}

export function exactPhraseMatch(haystack: string, needle: string): boolean {
  const normalizedNeedle = normalizeText(needle).trim();
  return normalizedNeedle.length > 0 && normalizeText(haystack).includes(normalizedNeedle);
}

// "labs" and "lab" are the same word. Leave short names such as FAS or CSS and endings such as status alone.
export function foldPlural(word: string): string {
  return word.length > 3 && /[^isu]s$/.test(word) ? word.slice(0, -1) : word;
}

export function tokenOverlapScore(
  haystack: string,
  tokens: string[],
  weight: number,
): { score: number; matches: string[] } {
  const haystackTokens = new Set(tokenize(haystack).map(foldPlural));
  const counted = new Set<string>();
  const matches = tokens.filter((token) => {
    const word = foldPlural(token);
    const match = haystackTokens.has(word) && !counted.has(word);
    counted.add(word);
    return match;
  });
  return {
    score: matches.length * weight,
    matches,
  };
}

export function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) {
      continue;
    }

    seen.add(value);
    result.push(value);
  }

  return result;
}

export function isTestPath(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    /tests?\.(swift|java|kt|cs)$/.test(lower) ||
    /^(tests?|__tests__)\//.test(lower) ||
    /(^|\/)test_[^/]+\.py$|_test\.(py|go|rb)$|\.(test|spec)\.[cm]?[jt]sx?$/.test(lower) ||
    lower.includes('/test/') ||
    lower.includes('/tests/') ||
    lower.includes('__tests__')
  );
}
