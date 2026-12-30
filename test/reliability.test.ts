import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGuide } from '../src/commands/guide.js';
import { runOnboard } from '../src/commands/onboard.js';
import { runVerify } from '../src/commands/verify.js';
import type { TaskBrief } from '../src/core/guide-ranking.js';
import { readManifest } from '../src/core/manifest.js';
import { foldPlural, tokenOverlapScore } from '../src/core/search.js';
import { containsTerm } from '../src/core/source-matches.js';
import { makeEmptyTempDir } from './helpers.js';

async function write(root: string, files: Record<string, string>) {
  for (const [file, body] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), body);
  }
}

function claim(id: string, text: string, paths: string[], extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    id,
    type: 'module',
    claim: text,
    topics: [],
    keywords: [],
    paths,
    evidence: [],
    confidence: 0.9,
    source: 'manual',
    updatedAt: '2026-12-30T00:00:00.000Z',
    ...extra,
  });
}

async function guide(root: string, task: string): Promise<TaskBrief> {
  const result = await runGuide(root, task, { format: 'json', strict: false });
  return JSON.parse(result.stdout ?? '{}') as TaskBrief;
}

const verify = (root: string, nonStrict = false) => runVerify(root, { nonStrict, strict: false });

describe('files ignored outside the root .gitignore', () => {
  it('leaves them out but keeps new, tracked and explicitly documented files', async () => {
    const root = await makeEmptyTempDir();
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    git('init', '-q');
    await write(root, {
      '.git/info/exclude': 'local.json\ntracked.json\ndocumented.json\n',
      'sub/.gitignore': 'nested.ts\n',
      'sub/nested.ts': 'x',
      'local.json': '{}',
      'tracked.json': '{}',
      'documented.json': '{}',
      'new file 文件.ts': 'x',
      '.projnavi/claims.jsonl': claim('doc', 'Documented file.', ['documented.json']),
    });
    git('add', '-f', 'tracked.json');
    await runOnboard(root);
    const manifest = await readManifest(root);
    const files = Object.keys(manifest?.files ?? {});
    expect(files).toEqual(expect.arrayContaining(['tracked.json', 'new file 文件.ts']));
    expect(files).not.toEqual(expect.arrayContaining(['local.json']));
    expect(files).not.toEqual(expect.arrayContaining(['sub/nested.ts']));
    expect(Object.keys(manifest?.evidence ?? {})).toEqual(['documented.json']);
    await fs.unlink(path.join(root, 'local.json'));
    expect((await verify(root)).exitCode).toBe(0);
  });
});

describe('submodules', () => {
  it('excludes their contents without disabling the filter for other files', async () => {
    const root = await makeEmptyTempDir();
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    git('init', '-q');
    await write(root, {
      '.git/info/exclude': 'local.json\n',
      'sub/.gitignore': 'nested.ts\n',
      'sub/nested.ts': 'x',
      'local.json': '{}',
      'app.ts': 'x',
      'vendor/lib.ts': 'x',
      'vendor/documented.ts': 'x',
      'libs/第二/lib.ts': 'x',
      'vendor-notes/keep.ts': 'x',
      '.projnavi/claims.jsonl': claim('doc', 'Documented file.', ['vendor/documented.ts']),
    });
    for (const submodule of ['vendor', 'libs/第二']) {
      git('update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},${submodule}`);
    }
    const result = await runOnboard(root);
    expect(result.stderr ?? '').not.toContain('Git reported');
    const manifest = await readManifest(root);
    expect(Object.keys(manifest?.files ?? {})).toEqual(['app.ts', 'vendor-notes/keep.ts']);
    expect(Object.keys(manifest?.evidence ?? {})).toEqual(['vendor/documented.ts']);
  });

  it('still indexes a repository that has only submodule contents to skip', async () => {
    const root = await makeEmptyTempDir();
    execFileSync('git', ['init', '-q'], { cwd: root });
    await write(root, { 'vendor/lib.ts': 'x' });
    execFileSync('git', ['update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},vendor`], { cwd: root });
    const result = await runOnboard(root);
    expect(result.stderr ?? '').not.toContain('Git reported');
    expect((await readManifest(root))?.files).toEqual({});
  });
});

describe('word matching', () => {
  it('treats simple plurals as one word and counts them once', () => {
    expect(['labs', 'accounts', 'fas', 'css', 'access', 'status', 'analysis'].map(foldPlural)).toEqual([
      'lab',
      'account',
      'fas',
      'css',
      'access',
      'status',
      'analysis',
    ]);
    expect(tokenOverlapScore('minimum lab count', ['lab', 'labs', 'minimum'], 1).score).toBe(2);
    expect(tokenOverlapScore('all labs', ['lab'], 1).score).toBe(1);
  });

  it('matches three-letter terms as words or camelCase parts only', () => {
    for (const text of ['fas', 'isFas', 'FASScope', 'fasCustomer', 'is_fas', 'FASs', '厂家FAS权限']) {
      expect(containsTerm(text, 'fas'), text).toBe(true);
    }
    for (const text of ['breakfast', 'fast', 'FastAPI', 'fasten']) {
      expect(containsTerm(text, 'fas'), text).toBe(false);
    }
    expect(containsTerm('labels', 'lab')).toBe(false);
    expect(containsTerm('customers', 'customer')).toBe(true);
  });

  it('judges short terms correctly wherever a read boundary falls', async () => {
    const root = await makeEmptyTempDir();
    const files: Record<string, string> = {};
    for (let shift = 0; shift <= 8; shift += 1) {
      const pad = ' '.repeat(65536 - shift);
      files[`yes${shift}.py`] = `${pad}fas ledger`;
      files[`no${shift}.py`] = `${pad.slice(5)}breakfasting ledger`;
    }
    files['end.py'] = 'ledger fas';
    await write(root, files);
    await runOnboard(root);
    const brief = await runGuide(root, 'fas ledger', { format: 'json', strict: false, maxItems: 30 });
    const paths = (JSON.parse(brief.stdout ?? '{}') as TaskBrief).readFirst.map((item) => item.path);
    expect(paths.sort()).toEqual(
      Object.keys(files)
        .filter((file) => !file.startsWith('no'))
        .sort(),
    );
  });
});

describe('notes and source disagree', () => {
  it('shows both, keeps the claim and stays at low confidence', async () => {
    const root = await makeEmptyTempDir();
    const files: Record<string, string> = { 'rules/access.py': 'allowed = True' };
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) {
      files[`src/${name}.py`] = 'invoice refund ledger window';
    }
    files['.projnavi/claims.jsonl'] = claim('access', 'Refund window rules for an invoice.', ['rules/access.py'], {
      keywords: ['refund window'],
    });
    await write(root, files);
    await runOnboard(root);
    const brief = await guide(root, 'invoice refund ledger window');
    const paths = brief.readFirst.map((item) => item.path);
    expect(paths).toHaveLength(8);
    expect(paths.slice(0, 2)).toEqual(['src/a.py', 'rules/access.py']);
    expect(brief.evidence.map((item) => item.claimId)).toEqual(['access']);
    expect(brief.confidence.label).toBe('low');
    expect(brief.warnings.join(' ')).toContain('point to different files');
  });
});

describe('evidence line ranges', () => {
  async function ranged(lines: [number, number], body: string) {
    const root = await makeEmptyTempDir();
    await write(root, {
      'service.py': body,
      '.projnavi/claims.jsonl': claim('range', 'Refund service.', ['service.py'], {
        evidence: [{ path: 'service.py', lines }],
      }),
    });
    await runOnboard(root);
    return root;
  }

  it.each<[[number, number], string]>([
    [[4, 9], 'a\nb\nc\n'],
    [[0, 2], 'a\nb\nc'],
    [[3, 2], 'a\nb\nc'],
  ])('fails on %j', async (lines, body) => {
    const root = await ranged(lines, body);
    const result = await verify(root);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Invalid evidence lines:\n- range: service.py');
    expect((await verify(root, true)).exitCode).toBe(0);
    expect((await guide(root, 'refund service')).warnings.join(' ')).toContain('range: service.py');
  });

  it.each<[string, [number, number], [number, number], string]>([
    ['valid', [1, 1], [1, 1], 'high'],
    ['suspicious', [1, 5], [1, 1], 'high'],
    ['invalid', [20, 21], [1, 1], 'medium'],
    ['invalid only in an unrelated claim', [1, 1], [20, 21], 'high'],
  ])('rates a strong match with %s lines', async (_, lines, unrelated, label) => {
    const root = await makeEmptyTempDir();
    const evidence = (file: string, range: [number, number]) => ({ evidence: [{ path: file, lines: range }] });
    await write(root, {
      'billing.py': 'invoice refund window',
      'login.py': 'password throttle',
      '.projnavi/claims.jsonl': [
        claim('billing', 'Invoice refund window rules.', ['billing.py'], {
          keywords: ['invoice refund window'],
          topics: ['refund'],
          ...evidence('billing.py', lines),
        }),
        claim('login', 'Password throttle.', ['login.py'], evidence('login.py', unrelated)),
      ].join('\n'),
    });
    await runOnboard(root);
    const brief = await guide(root, 'invoice refund window');
    expect(brief.confidence.label).toBe(label);
    expect(brief.readFirst.map((item) => item.path)).toEqual(['billing.py']);
    expect(brief.evidence.map((item) => item.claimId)).toEqual(['billing']);
    expect(brief.warnings.join(' ').includes('starts after')).toBe(label === 'medium');
  });

  it('reports claims without any line range during onboarding only', async () => {
    const root = await makeEmptyTempDir();
    await write(root, {
      'service.py': 'a',
      '.projnavi/claims.jsonl': [
        claim('none', 'Refund service.', ['service.py'], { evidence: [{ path: 'service.py' }] }),
        claim('some', 'Refund rules.', ['service.py'], {
          evidence: [{ path: 'service.py' }, { path: 'service.py', lines: [1, 1] }],
        }),
      ].join('\n'),
    });
    expect((await runOnboard(root)).stderr).toContain('1 claims have no evidence line ranges');
    expect((await verify(root)).stderr).toBeUndefined();
  });

  it.each<[[number, number], string]>([
    [[1, 1], 'a\nb\n'],
    [[2, 4], 'a\nb\nc'],
  ])('asks for a review of %j without failing', async (lines, body) => {
    const result = await verify(await ranged(lines, body));
    expect(result).toMatchObject({ exitCode: 0, stdout: 'All tracked projnavi data is fresh.' });
    expect(result.stderr).toContain('Evidence lines to review:\n- range: service.py');
  });

  it.each<[[number, number], string]>([
    [[3, 3], 'a\nb\nc'],
    [[1, 1], 'a\n'],
    [[1, 1], ''],
  ])('accepts %j', async (lines, body) => {
    expect((await verify(await ranged(lines, body))).stderr).toBeUndefined();
  });
});
