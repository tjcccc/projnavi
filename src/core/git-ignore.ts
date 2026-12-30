import { spawn } from 'node:child_process';

export interface GitIgnoreResult {
  ignored: Set<string>;
  warning?: string;
}

/**
 * Paths that do not belong in this repository's shared manifest: everything Git ignores through nested ignore files,
 * .git/info/exclude or the user's global file, and the contents of submodules, which are another repository and can be
 * absent from a clone. Tracked files are never reported. Outside a repository, or without Git, nothing is reported.
 */
export async function gitIgnoredPaths(root: string, paths: string[]): Promise<GitIgnoreResult> {
  let result = await checkIgnore(root, paths);
  const inSubmodules = new Set<string>();
  // Git rejects the whole batch when one path is inside a submodule. Look them up only then.
  if (/is in submodule/.test(result.errors)) {
    const submodules = await listSubmodules(root);
    for (const path of paths) {
      if (submodules.some((submodule) => path.startsWith(`${submodule}/`))) {
        inSubmodules.add(path);
      }
    }
    result = await checkIgnore(
      root,
      paths.filter((path) => !inSubmodules.has(path)),
    );
  }

  if (result.code === 0 || result.code === 1) {
    return { ignored: new Set([...inSubmodules, ...splitPaths(result.output)]) };
  }
  if (result.code === null || /not a git repository/i.test(result.errors)) {
    return { ignored: inSubmodules };
  }
  const reason = result.errors.trim().split('\n')[0] || `exit ${result.code}`;
  return { ignored: inSubmodules, warning: `Only the root .gitignore was applied. Git reported: ${reason}` };
}

function checkIgnore(root: string, paths: string[]): Promise<GitResult> {
  if (!paths.length) {
    return Promise.resolve({ code: 1, output: '', errors: '' });
  }
  return runGit(root, ['check-ignore', '-z', '--stdin'], `${paths.join('\0')}\0`);
}

async function listSubmodules(root: string): Promise<string[]> {
  const { output } = await runGit(root, ['ls-files', '--stage', '-z']);
  // Mode 160000 marks a submodule: "<mode> <object> <stage>\t<path>".
  return splitPaths(output)
    .filter((entry) => entry.startsWith('160000 '))
    .map((entry) => entry.slice(entry.indexOf('\t') + 1));
}

function splitPaths(output: string): string[] {
  return output.split('\0').filter(Boolean);
}

interface GitResult {
  /** Null when Git could not be started. */
  code: number | null;
  output: string;
  errors: string;
}

function runGit(root: string, args: string[], input = ''): Promise<GitResult> {
  return new Promise((resolve) => {
    const git = spawn('git', ['-c', 'core.fsmonitor=false', ...args], {
      cwd: root,
      env: { ...process.env, LC_ALL: 'C' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const output: Buffer[] = [];
    const errors: Buffer[] = [];
    git.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    git.stderr.on('data', (chunk: Buffer) => errors.push(chunk));
    // Git can exit before reading its input, for example outside a repository.
    git.stdin.on('error', () => undefined);
    git.on('error', () => resolve({ code: null, output: '', errors: '' }));
    git.on('close', (code) =>
      resolve({
        code: code ?? -1,
        output: Buffer.concat(output).toString('utf8'),
        errors: Buffer.concat(errors).toString('utf8'),
      }),
    );
    git.stdin.end(input);
  });
}
