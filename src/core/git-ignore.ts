import { spawn } from 'node:child_process';

export interface GitIgnoreResult {
  ignored: Set<string>;
  warning?: string;
}

/**
 * Paths Git ignores through any source: nested ignore files, .git/info/exclude and the user's global file.
 * Without this, a file ignored only on one machine enters the shared manifest and is missing everywhere else.
 * Tracked files are never reported. Outside a repository, or without Git, nothing is ignored here.
 */
export async function gitIgnoredPaths(root: string, paths: string[]): Promise<GitIgnoreResult> {
  if (!paths.length) {
    return { ignored: new Set() };
  }
  return new Promise((resolve) => {
    const git = spawn('git', ['-c', 'core.fsmonitor=false', 'check-ignore', '-z', '--stdin'], {
      cwd: root,
      env: { ...process.env, LC_ALL: 'C' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const output: Buffer[] = [];
    let errors = '';
    git.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    git.stderr.on('data', (chunk: Buffer) => {
      errors += chunk.toString('utf8');
    });
    // Git can exit before reading its input, for example outside a repository.
    git.stdin.on('error', () => undefined);
    git.on('error', () => resolve({ ignored: new Set() }));
    git.on('close', (code) => {
      if (code === 0 || code === 1) {
        resolve({ ignored: new Set(Buffer.concat(output).toString('utf8').split('\0').filter(Boolean)) });
      } else if (/not a git repository/i.test(errors)) {
        resolve({ ignored: new Set() });
      } else {
        const reason = errors.trim().split('\n')[0] || `exit ${code}`;
        resolve({ ignored: new Set(), warning: `Only the root .gitignore was applied. Git reported: ${reason}` });
      }
    });
    git.stdin.end(paths.join('\0') + '\0');
  });
}
