import { orderedBatches } from './batches.js';
import { checkLineRanges, createLineCounter, type LineIssue } from './line-ranges.js';
import { createFileHasher, readManifest } from './manifest.js';
import { normalizeRelPath, resolveInRoot } from './paths.js';
import type { Claim, Glossary, Manifest } from './schemas.js';

export interface VerifyIssue {
  path: string;
  kind: 'changed' | 'missing' | 'untracked';
  claims: string[];
  message: string;
}

export interface VerifyReport {
  changedFiles: VerifyIssue[];
  missingFiles: VerifyIssue[];
  untrackedFiles: VerifyIssue[];
  staleClaims: string[];
  /** Evidence line ranges that point at nothing. */
  invalidRanges: LineIssue[];
  /** Ranges that resolve but look like placeholders or overshoot the file. */
  suspiciousRanges: LineIssue[];
  manifestFound: boolean;
}

export async function verifyFreshness(root: string, claims: Claim[], glossary: Glossary): Promise<VerifyReport> {
  const manifest = await readManifest(root);
  return verifyAgainstManifest(root, manifest, claims, glossary);
}

export async function verifyAgainstManifest(
  root: string,
  manifest: Manifest | null,
  claims: Claim[],
  glossary: Glossary,
  inspect?: (path: string) => ((chunk: Buffer) => void) | undefined,
): Promise<VerifyReport> {
  if (!manifest) {
    return {
      changedFiles: [],
      missingFiles: [],
      untrackedFiles: [],
      staleClaims: [],
      invalidRanges: [],
      suspiciousRanges: [],
      manifestFound: false,
    };
  }

  const targets = collectVerifyTargets(manifest, claims, glossary);
  const changedFiles: VerifyIssue[] = [];
  const missingFiles: VerifyIssue[] = [];
  const untrackedFiles: VerifyIssue[] = [];
  const staleClaimIds = new Set<string>();

  const ranged = new Set(
    claims.flatMap((claim) => claim.evidence.filter((item) => item.lines).map((item) => normalizeRelPath(item.path))),
  );
  const lineCounts = new Map<string, number>();

  const hashFile = createFileHasher();
  const checks = orderedBatches(targets, async (target, slot) => {
    const known = manifest.evidence[target.path] ?? manifest.files[target.path] ?? manifest.notes[target.path];
    if (!known) {
      return 'untracked';
    }
    const search = inspect?.(target.path);
    const counter = ranged.has(target.path) ? createLineCounter() : undefined;
    const hash = await hashFile(resolveInRoot(root, target.path), slot, (chunk) => {
      search?.(chunk);
      counter?.add(chunk);
    });
    if (counter) {
      lineCounts.set(target.path, counter.total());
    }
    return hash === known.hash ? 'fresh' : 'changed';
  });

  for await (const [target, result] of checks) {
    if (result.status === 'fulfilled' && result.value === 'untracked') {
      untrackedFiles.push({
        path: target.path,
        kind: 'untracked',
        claims: target.claims,
        message: `${target.path} is referenced but not tracked in manifest.json. Run projnavi onboard.`,
      });
      continue;
    }

    if (result.status === 'rejected') {
      if (!isNodeError(result.reason) || result.reason.code !== 'ENOENT') {
        throw result.reason;
      }
      missingFiles.push({
        path: target.path,
        kind: 'missing',
        claims: target.claims,
        message: `${target.path} is missing.`,
      });
    } else if (result.value === 'changed') {
      changedFiles.push({
        path: target.path,
        kind: 'changed',
        claims: target.claims,
        message: `${target.path} changed since manifest generation.`,
      });
    } else {
      continue;
    }
    for (const claimId of target.claims) {
      staleClaimIds.add(claimId);
    }
  }

  const ranges = checkLineRanges(claims, lineCounts, normalizeRelPath);

  return {
    changedFiles,
    missingFiles,
    untrackedFiles,
    staleClaims: [...staleClaimIds].sort(),
    invalidRanges: ranges.invalid,
    suspiciousRanges: ranges.suspicious,
    manifestFound: true,
  };
}

function collectVerifyTargets(
  manifest: Manifest,
  claims: Claim[],
  glossary: Glossary,
): Array<{ path: string; claims: string[] }> {
  const pathToClaims = new Map<string, Set<string>>();

  for (const path of [
    ...Object.keys(manifest.files),
    ...Object.keys(manifest.notes),
    ...Object.keys(manifest.evidence),
  ]) {
    pathToClaims.set(normalizeRelPath(path), new Set(manifest.evidence[path]?.claimIds ?? []));
  }

  for (const claim of claims) {
    for (const rawPath of [...claim.paths, ...claim.evidence.map((item) => item.path)]) {
      const relativePath = normalizeRelPath(rawPath);
      const claimIds = pathToClaims.get(relativePath) ?? new Set<string>();
      claimIds.add(claim.id);
      pathToClaims.set(relativePath, claimIds);
    }
  }

  for (const term of glossary.terms) {
    for (const rawPath of term.paths) {
      const relativePath = normalizeRelPath(rawPath);
      const claimIds = pathToClaims.get(relativePath) ?? new Set<string>();
      pathToClaims.set(relativePath, claimIds);
    }
  }

  return [...pathToClaims.entries()]
    .map(([targetPath, claims]) => ({ path: targetPath, claims: [...claims].sort() }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
