import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const cli = path.resolve('dist/cli.js');
const cases = [
  {
    task: 'Change guide ranking and task brief scoring with tests',
    required: ['src/core/guide-ranking.ts', 'src/commands/guide.ts', 'test/guide.test.ts'],
    supporting: ['scripts/compare-guide.mjs', 'src/core/source-matches.ts', 'src/cli.ts'],
  },
  {
    task: 'Fix stale evidence warnings for changed files during verify',
    required: ['src/core/verify.ts', 'src/commands/verify.ts', 'test/verify.test.ts'],
    supporting: [
      'src/core/onboard-scan.ts',
      'src/core/manifest.ts',
      'src/core/line-ranges.ts',
      'test/reliability.test.ts',
    ],
  },
  {
    task: 'Preserve managed sections on repeated Claude Code integration',
    required: ['src/commands/init.ts', 'src/core/templates.ts', 'test/init.test.ts'],
    supporting: ['docs/claude-usage.md'],
  },
  {
    task: 'Change invoice settlement status including migration and tests',
    required: ['billing/invoice.py', 'migrations/invoice_settlement.sql', 'tests/test_invoice.py'],
    fixture: true,
  },
  {
    task: 'Fix cart badge display in the template and tests',
    required: ['cart/badge.ts', 'cart/badge.html', 'cart/badge.spec.ts'],
    fixture: true,
  },
];

const fixture = mkdtempSync(path.join(tmpdir(), 'projnavi-quality-'));
const run = (cwd, ...args) => execFileSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
let hits = 0;
let expected = 0;
let relevant = 0;
let count = 0;
let bytes = 0;
try {
  for (const [file, body] of Object.entries({
    'billing/invoice.py': 'def settlement_status(invoice): return invoice.status',
    'migrations/invoice_settlement.sql': 'ALTER TABLE invoice ADD COLUMN settlement_status TEXT;',
    'tests/test_invoice.py': 'def test_invoice_settlement_status(): assert settlement_status(invoice)',
    'cart/badge.ts': 'export const cartBadge = cart.itemCount;',
    'cart/badge.html': '<span>{{cartBadge}}</span>',
    'cart/badge.spec.ts': 'expect(cartBadge).toEqual(cart.itemCount);',
    'tests/test_status.py': 'def test_server_status(): pass',
    'profile/badge.ts': 'export const badge = profile.name;',
  })) {
    const target = path.join(fixture, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  run(fixture, 'onboard');
  for (const { task, required, supporting = [], fixture: synthetic } of cases) {
    const cwd = synthetic ? fixture : process.cwd();
    const start = performance.now();
    const text = run(cwd, 'guide', task);
    const ms = performance.now() - start;
    const brief = JSON.parse(run(cwd, 'guide', task, '--format', 'json'));
    const paths = new Set(brief.readFirst.map((item) => item.path));
    const allowed = new Set([...required, ...supporting]);
    const missed = required.filter((file) => !paths.has(file));
    const extra = [...paths].filter((file) => !allowed.has(file));
    const wrongTests = brief.suggestedTests.filter((file) => !allowed.has(file));
    const found = required.length - missed.length;
    const size = Buffer.byteLength(text);
    hits += found;
    expected += required.length;
    relevant += paths.size - extra.length;
    count += paths.size;
    bytes += size;
    console.log(task, { found, size, ms: Math.round(ms), missed, extra, wrongTests });
    if (!found || wrongTests.length || text !== run(cwd, 'guide', task)) {
      process.exitCode = 1;
    }
  }
  const precision = count ? relevant / count : 0;
  const tokensPerHit = bytes / 4 / hits;
  console.log({ recall: hits / expected, precision, bytes, tokensPerHit });
  if (hits / expected < 0.9 || precision < 0.85 || tokensPerHit > 80) {
    process.exitCode = 1;
  }
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
