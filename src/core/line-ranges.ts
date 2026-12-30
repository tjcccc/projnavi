import type { Claim } from './schemas.js';

export interface LineIssue {
  claimId: string;
  message: string;
}

// Counts lines from the chunks already read for hashing.
export function createLineCounter() {
  let newlines = 0;
  let last = 0x0a;
  return {
    add(chunk: Buffer) {
      for (let at = chunk.indexOf(0x0a); at !== -1; at = chunk.indexOf(0x0a, at + 1)) {
        newlines += 1;
      }
      last = chunk[chunk.length - 1] ?? last;
    },
    total: () => newlines + (last === 0x0a ? 0 : 1),
  };
}

/** Invalid ranges point at nothing. Suspicious ones are readable but unlikely to be what the author meant. */
export function checkLineRanges(claims: Claim[], lineCounts: Map<string, number>, normalize: (path: string) => string) {
  const invalid: LineIssue[] = [];
  const suspicious: LineIssue[] = [];
  for (const claim of claims) {
    for (const { path, lines } of claim.evidence) {
      const count = lineCounts.get(normalize(path));
      if (!lines || count === undefined) {
        continue;
      }
      const [start, end] = lines;
      const range = `${claim.id}: ${path}:${start}-${end}`;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
        invalid.push({ claimId: claim.id, message: `${range} is not a valid line range.` });
      } else if (start > Math.max(count, 1)) {
        invalid.push({ claimId: claim.id, message: `${range} starts after the last line (${count}).` });
      } else if (end > Math.max(count, 1)) {
        suspicious.push({ claimId: claim.id, message: `${range} ends after the last line (${count}).` });
      } else if (end === 1 && count > 1) {
        suspicious.push({ claimId: claim.id, message: `${range} covers only the first of ${count} lines.` });
      }
    }
  }
  return { invalid, suspicious };
}
