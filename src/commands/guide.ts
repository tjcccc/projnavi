import { formatWarnings, loadClaims } from '../core/claims.js';
import { loadGlossary } from '../core/glossary.js';
import { buildTaskBrief, formatBriefMarkdown } from '../core/guide-ranking.js';
import { readManifest } from '../core/manifest.js';
import { loadNoteDocs } from '../core/notes.js';
import { sourceSearch } from '../core/source-matches.js';
import { verifyAgainstManifest } from '../core/verify.js';
import type { CommandResult } from './types.js';
import { fail, ok } from './types.js';

export interface GuideOptions {
  format: 'text' | 'json';
  strict: boolean;
  maxItems?: number;
  detailed?: boolean;
}

export async function runGuide(root: string, task: string, options: GuideOptions): Promise<CommandResult> {
  const claimsResult = await loadClaims(root);
  const glossaryResult = await loadGlossary(root);
  const parserWarnings = [
    ...formatWarnings(claimsResult.warnings, '.projnavi/claims.jsonl'),
    ...formatWarnings(glossaryResult.warnings, '.projnavi/glossary.json'),
  ];

  if (options.strict && parserWarnings.length > 0) {
    return fail(parserWarnings.join('\n'));
  }

  const [notes, manifest] = await Promise.all([loadNoteDocs(root), readManifest(root)]);
  const search = sourceSearch(task, manifest);
  const verifyReport = await verifyAgainstManifest(
    root,
    manifest,
    claimsResult.value,
    glossaryResult.value,
    search.inspect,
  );

  const brief = buildTaskBrief({
    task,
    sources: search.rank(),
    claims: claimsResult.value,
    glossary: glossaryResult.value,
    notes,
    manifest,
    verifyReport,
    parserWarnings,
    detailed: options.format === 'text' && options.detailed === true,
    ...(options.maxItems !== undefined ? { maxItems: options.maxItems } : {}),
  });

  if (options.format === 'json') {
    return ok(JSON.stringify(brief, null, 2));
  }

  return ok(formatBriefMarkdown(brief, options.detailed));
}
