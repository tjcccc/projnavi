import { promises as fs } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runOnboard } from '../src/commands/onboard.js';
import { runVerify } from '../src/commands/verify.js';
import { makeEmptyTempDir, makeTempRepo } from './helpers.js';

describe('verify command', () => {
  it('seeds examples once and respects their removal on subsequent onboarding', async () => {
    const root = await makeEmptyTempDir();
    await runOnboard(root);
    for (const directory of ['flows', 'modules']) {
      const folder = path.join(root, '.projnavi', directory);
      await fs.unlink(path.join(folder, 'example.md'));
      await fs.writeFile(path.join(folder, 'billing.md'), '# Billing');
    }
    await runOnboard(root);
    for (const directory of ['flows', 'modules']) {
      expect(await fs.readdir(path.join(root, '.projnavi', directory))).toEqual(['billing.md']);
    }
  });

  it('does not rewrite manifest when tracked content is unchanged', async () => {
    const root = await makeTempRepo();

    const first = await runOnboard(root);
    expect(first.stdout).toContain('updated .projnavi/manifest.json');
    const manifestPath = path.join(root, '.projnavi', 'manifest.json');
    const firstManifest = await fs.readFile(manifestPath, 'utf8');
    expect(firstManifest).not.toContain('mtimeMs');

    const second = await runOnboard(root);
    expect(second.stdout).toContain('left .projnavi/manifest.json unchanged');
    await expect(fs.readFile(manifestPath, 'utf8')).resolves.toBe(firstManifest);
  });

  it('detects changed evidence files and stale claims', async () => {
    const root = await makeTempRepo();
    await runOnboard(root);

    await fs.appendFile(path.join(root, 'src/api/users.ts'), '\nexport const changed = true;\n', 'utf8');

    const result = await runVerify(root, { nonStrict: false, strict: false });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('src/api/users.ts changed');
    expect(result.stderr).toContain('claim-users-route-001');

    const nonStrict = await runVerify(root, { nonStrict: true, strict: false });
    expect(nonStrict.exitCode).toBe(0);
    expect(nonStrict.stdout).toContain('src/api/users.ts changed');
  });

  it('detects same-size edits with restored timestamps and deleted evidence', async () => {
    const root = await makeTempRepo();
    const file = path.join(root, 'src/api/users.ts');
    const fixedTime = new Date('2026-01-01T00:00:00Z');
    await fs.utimes(file, fixedTime, fixedTime);
    await runOnboard(root);
    const stat = await fs.stat(file);
    const content = await fs.readFile(file);
    content[0] = content[0]! ^ 1;
    await fs.writeFile(file, content);
    await fs.utimes(file, stat.atime, stat.mtime);
    await fs.unlink(path.join(root, 'src/api/users.test.ts'));

    const result = await runVerify(root, { nonStrict: false, strict: false });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('src/api/users.ts changed');
    expect(result.stderr).toContain('src/api/users.test.ts is missing');
    expect(result.stderr).toContain('claim-users-route-001');
    expect(result.stderr).toContain('claim-users-test-001');
  });
});
