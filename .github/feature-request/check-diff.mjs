/* global process, console */
// Refuses a feature-request build whose changes touch protected paths or add dependencies
// (docs/FEATURE-REQUESTS.md, "Builds", step 4). Run from the repository root after the agent.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PROTECTED = [
  '.github/',
  'render.yaml',
  'Dockerfile',
  'CLAUDE.md',
  'docs/FEATURE-REQUESTS.md',
  'packages/server/src/accounts/',
  'packages/server/src/feature-requests/',
  'packages/shared/src/accounts.ts',
  'packages/shared/src/feature-requests.ts',
  'packages/client/src/account.ts',
  'packages/client/src/account-panel.ts',
  'packages/client/src/feature-requests-panel.ts',
  'packages/client/src/feature-board-panel.ts',
  'packages/client/src/feature-inbox-panel.ts',
  'packages/client/src/admin.ts',
  'packages/client/admin.html',
  'packages/client/public/privacy.html',
  'packages/client/public/terms.html',
  'packages/client/public/terms-of-sale.html',
  'e2e/accounts.spec.ts',
  'e2e/feature-requests.spec.ts',
  'e2e/feature-board.spec.ts',
  'e2e/feature-auto-build.spec.ts',
  'e2e/feature-pledges.spec.ts',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.nvmrc',
];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
// Tracked changes and new files, NUL-separated so odd names can't split.
const changed = new Set([
  ...git('diff', '--name-only', '-z', 'HEAD').split('\0'),
  ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
].filter(Boolean));

const problems = [];
for (const file of changed) {
  if (PROTECTED.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p))) problems.push(`protected path: ${file}`);
  if (file.endsWith('package.json')) {
    let before = {};
    try { before = JSON.parse(git('show', `HEAD:${file}`)); } catch { /* new package */ }
    const after = JSON.parse(readFileSync(file, 'utf8'));
    for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      const a = JSON.stringify(before[key] ?? {});
      const b = JSON.stringify(after[key] ?? {});
      if (a !== b) problems.push(`dependency change: ${file} ${key}`);
    }
  }
}
if (changed.size === 0) problems.push('no changes were made');

if (problems.length) {
  console.log(problems.join('\n'));
  process.exit(1);
}
console.log(`${changed.size} files changed, none protected`);
