import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resolveAcceptedSourceCommit } from './resolveAcceptedSourceCommit.js';
import { resolveExternalSuiteInvocations } from './resolveExternalSuiteInvocations.js';
import { resolveRequiredExternalScripts } from './resolveRequiredExternalScripts.js';
import { verifyExternalAcceptanceAsync } from './verifyExternalAcceptanceAsync.js';

const directories: string[] = [];
const manifest = {
  ankh: { ciImpact: { suites: [{ execution: 'external', kind: 'e2e', script: 'test:web' }] } },
  name: 'consumer',
  scripts: { 'test:web': 'echo web' },
  version: '1.0.0',
};
const workflow = `
on: [push]
jobs:
  web:
    name: web-\${{ matrix.browser }}
    steps:
      - uses: actions/checkout@v4
      - run: bun run test:web --project=\${{ matrix.browser }}
`;
const passedStep = { conclusion: 'success', name: 'Run bun run test:web --project=chromium' };

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true })),
  );
});

test('requires each declared external script and rejects unverifiable declarations', () => {
  expect(resolveRequiredExternalScripts(manifest)).toEqual(['test:web']);
  expect(resolveRequiredExternalScripts({ scripts: {} })).toEqual([]);
  expect(() => resolveRequiredExternalScripts({ ...manifest, scripts: {} })).toThrow(
    'Invalid external suite declaration',
  );
});

test('accepts only invocations whose failure reaches the job conclusion', () => {
  const invocations = (run: string, extra = '') =>
    resolveExternalSuiteInvocations(
      'w.yml',
      `on: push\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n      - run: ${JSON.stringify(run)}\n${extra}`,
      ['test:web'],
    ).length;

  expect(invocations('bun run test:web')).toBe(1);
  expect(invocations('for i in 1; do\n  true\ndone\nURL=x bun run test:web')).toBe(1);
  for (const run of [
    'bun run test:web || true',
    'bun run test:web && echo ok',
    'if false; then\nbun run test:web\nfi',
    'set +e\nbun run test:web',
    'bun run test:web:other',
    'echo bun run test:web',
  ]) {
    expect(invocations(run)).toBe(0);
  }
  expect(invocations('bun run test:web', '        continue-on-error: true\n')).toBe(0);
  expect(invocations('bun run test:web', '        working-directory: sub\n')).toBe(0);
});

test('passes only when every matrix job of the exact source executed the suite', async () => {
  const { cwd, head } = await createRepositoryAsync();
  const verify = async (jobs: readonly object[], run: object = {}) =>
    verifyExternalAcceptanceAsync({
      cwd,
      environment: { GITHUB_REPOSITORY: 'o/r' },
      request: async (url) => {
        const response = Response.json(
          url.includes('/jobs?')
            ? { jobs, total_count: jobs.length }
            : {
                total_count: 1,
                workflow_runs: [
                  {
                    head_branch: 'main',
                    head_sha: head,
                    id: 1,
                    path: '.github/workflows/web.yml',
                    status: 'completed',
                    ...run,
                  },
                ],
              },
        );
        return Promise.resolve(response);
      },
      waitAsync: async () => Promise.resolve(),
    });
  const job = { conclusion: 'success', head_sha: head, name: 'web-chromium', steps: [passedStep] };

  await verify([job]);
  for (const jobs of [
    [],
    [job, { ...job, conclusion: 'failure', name: 'web-webkit' }],
    [{ ...job, steps: [{ ...passedStep, conclusion: 'skipped' }] }],
    [{ ...job, steps: [] }],
  ]) {
    await expect(verify(jobs)).rejects.toThrow('External acceptance blocked');
  }
  await expect(verify([job], { head_sha: 'b'.repeat(40) })).rejects.toThrow('no push run');
  await expect(verify([job], { status: 'in_progress' })).rejects.toThrow('has not completed');
});

test('blocks candidates that change more than release metadata, including recovery', async () => {
  const { cwd, head, git } = await createRepositoryAsync();
  const bumped = JSON.stringify({ ...manifest, version: '1.0.1' });
  await writeFile(join(cwd, 'package.json'), bumped);
  await writeFile(join(cwd, 'CHANGELOG.md'), 'release\n');

  expect(resolveAcceptedSourceCommit(cwd)).toBe(head);
  git('add', '--all');
  git('commit', '-m', 'chore(release): version packages [skip ci]');
  expect(resolveAcceptedSourceCommit(cwd)).toBe(head);

  await writeFile(join(cwd, 'bun.lock'), 'updated\n');
  expect(() => resolveAcceptedSourceCommit(cwd)).toThrow('bun.lock');
  await rm(join(cwd, 'bun.lock'));
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ ...manifest, dependencies: {} }));
  expect(() => resolveAcceptedSourceCommit(cwd)).toThrow('package.json');
});

/*** Create a committed consumer repository with one external suite workflow. */
async function createRepositoryAsync() {
  const cwd = await mkdtemp(join(tmpdir(), 'devtools-external-acceptance-'));
  directories.push(cwd);
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  await mkdir(join(cwd, '.github/workflows'), { recursive: true });
  await writeFile(join(cwd, '.github/workflows/web.yml'), workflow);
  await writeFile(join(cwd, 'package.json'), JSON.stringify(manifest));
  git('init', '-b', 'main');
  git('config', 'user.name', 'test');
  git('config', 'user.email', 'test@example.invalid');
  git('add', '--all');
  git('commit', '-m', 'feat: source');
  return { cwd, git, head: git('rev-parse', 'HEAD') };
}
