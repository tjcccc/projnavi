import { promises as fs } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGuide } from '../src/commands/guide.js';
import { runOnboard } from '../src/commands/onboard.js';
import type { TaskBrief } from '../src/core/guide-ranking.js';
import { readManifest } from '../src/core/manifest.js';
import { makeEmptyTempDir, makeTempRepo } from './helpers.js';

async function query(root: string, task: string): Promise<TaskBrief> {
  const result = await runGuide(root, task, { format: 'json', strict: false });
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout ?? '{}') as TaskBrief;
}

describe('source retrieval', () => {
  it('discovers polyglot files and tests without indexing environments or source text', async () => {
    const root = await makeEmptyTempDir();
    const files = [
      'models/invoice.py',
      'tests/test_invoice.py',
      'invoice_test.py',
      'versions/invoice.sql',
      'panel.html',
      'panel.scss',
      'PanelTests.swift',
      '.venv/lib/ignored.py',
      'cache/temp.py',
    ];
    await fs.writeFile(path.join(root, '.gitignore'), 'cache/\n');
    for (const file of files) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), 'examplePrivateSymbol');
    }
    const result = await runOnboard(root);
    expect(result.stderr).toContain('No claims');
    const manifest = await readManifest(root);
    expect(Object.keys(manifest?.files ?? {})).toEqual(expect.arrayContaining(files.slice(0, 7)));
    expect(manifest?.inventory.tests).toEqual(
      expect.arrayContaining(['tests/test_invoice.py', 'invoice_test.py', 'PanelTests.swift']),
    );
    expect(JSON.stringify(manifest)).not.toMatch(/ignored.py|temp.py|examplePrivateSymbol/);
  });

  it('finds an undocumented identifier across hash chunks and keeps stale warnings', async () => {
    const root = await makeEmptyTempDir();
    const file = path.join(root, 'handler.py');
    await fs.writeFile(file, ' '.repeat(65533) + 'reconcileInvoice');
    await runOnboard(root);
    await fs.appendFile(file, '\n');
    const brief = await query(root, 'Fix reconcileInvoice');
    expect(brief.readFirst[0]?.path).toBe('handler.py');
    expect(brief.confidence.label).toBe('low');
    expect(brief.staleDataWarnings.join(' ')).toContain('handler.py');
    expect((await query(root, 'UnknownWidget')).readFirst).toEqual([]);
  });

  it('finds a single rare identifier and rejects a misleading high-confidence match', async () => {
    const root = await makeTempRepo();
    await fs.writeFile(path.join(root, 'billing.py'), 'invoice reconciliation ledger');
    await runOnboard(root);
    const single = await query(root, 'reconciliation');
    expect(single.readFirst[0]?.path).toBe('billing.py');
    const brief = await query(root, 'get users invoice reconciliation ledger');
    expect(brief.confidence.label).not.toBe('high');
  });

  it('adds a matching view and test to a documented implementation', async () => {
    const root = await makeTempRepo();
    await fs.writeFile(path.join(root, 'src/api/users.html'), 'users directory');
    await runOnboard(root);
    const brief = await query(root, 'get users directory display and tests');
    expect(brief.readFirst.map((item) => item.path)).toEqual(
      expect.arrayContaining(['src/api/users.ts', 'src/api/users.html', 'src/api/users.test.ts']),
    );
    expect(brief.suggestedTests).toContain('src/api/users.test.ts');
  });
});
