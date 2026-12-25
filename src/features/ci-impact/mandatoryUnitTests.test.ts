import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { planCiImpact, runCiImpact } from '../../ci-impact.js';

import { hasValidCiImpactBunTest } from './hasValidCiImpactBunTest.js';

const directories: string[] = [];
const scripts = { test: 'bun test' };
const base = 'a'.repeat(40);

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true })),
  );
});

test('accepts only explicit test files below a configured root', () => {
  const isValid = (always: unknown) => hasValidCiImpactBunTest({ always, roots: ['src'] });

  expect(isValid(['src/a.test.ts', 'src/deep/b_spec.tsx'])).toBe(true);
  expect(isValid([])).toBe(true);
  expect(isValid('src/a.test.ts')).toBe(false);
  for (const file of [1, 'src/a.ts', 'src', 'test/a.test.ts', 'src-other/a.test.ts']) {
    expect(isValid([file])).toBe(false);
  }
  for (const file of ['/src/a.test.ts', 'src/../a.test.ts', 'src/*.test.ts']) {
    expect(isValid([file])).toBe(false);
  }
});

test('keeps documentation skips and fails closed on an invalid declaration', () => {
  const invalid = { unit: { always: ['src/missing-suffix.ts'], roots: ['src'] } };

  expect(planCiImpact(['docs/a.md'], scripts, invalid, base).unit.mode).toBe('skip');
  expect(planCiImpact(['src/a.ts'], scripts, invalid, base).unit).toEqual({
    mode: 'full',
    reason: 'Invalid mandatory unit test declaration',
    scripts: ['test'],
  });
});

test('runs mandatory tests that the import graph does not select', async () => {
  const { cwd, plan, run } = await createRepository(['src/mandatory.test.ts']);
  await commit(cwd, 'src/source.ts', 'export const source = 2;\n');

  expect(plan().mode).toBe('changed');
  expect(await run()).toEqual(['mandatory']);
});

test('skips mandatory tests for documentation-only changes', async () => {
  const { cwd, plan, run } = await createRepository(['src/mandatory.test.ts']);
  await commit(cwd, 'docs/guide.md', 'Guide\n');

  expect(plan().mode).toBe('skip');
  expect(await run()).toEqual([]);
});

test('does not execute mandatory tests a second time in a full run', async () => {
  const { cwd, plan, run } = await createRepository(['src/mandatory.test.ts']);
  await commit(cwd, 'bunfig.toml', '\n');

  expect(plan().mode).toBe('full');
  expect(await run()).toEqual(['mandatory']);
});

test('runs the full test script when a malformed declaration is dropped by parsing', async () => {
  const { cwd, plan } = await createRepository(['src/source.ts']);
  await commit(cwd, 'src/source.ts', 'export const source = 2;\n');

  expect(plan().mode).toBe('full');
});

/*** Build a real Git repository whose only test has no import edge to its source file. */
async function createRepository(always: readonly string[]) {
  const cwd = await mkdtemp(join(tmpdir(), 'devtools-ci-impact-always-'));
  directories.push(cwd);
  const runnerTemp = join(cwd, '.runner');
  const logPath = join(runnerTemp, 'runs.log');
  git(cwd, 'init', '--quiet');
  await write(
    cwd,
    'package.json',
    JSON.stringify({ ankh: { ciImpact: { unit: { always, roots: ['src'] } } }, scripts }),
  );
  await write(cwd, '.gitignore', '.runner\n');
  await write(cwd, 'src/source.ts', 'export const source = 1;\n');
  await write(
    cwd,
    'src/mandatory.test.ts',
    [
      "import { appendFileSync } from 'node:fs';",
      "import { test } from 'bun:test';",
      `test('mandatory', () => appendFileSync(${JSON.stringify(logPath)}, 'mandatory\\n'));`,
      '',
    ].join('\n'),
  );
  await mkdir(runnerTemp);
  await commit(cwd);
  const environment = {
    ANKH_CI_BASE_SHA: git(cwd, 'rev-parse', 'HEAD').trim(),
    GITHUB_EVENT_NAME: 'pull_request',
    RUNNER_TEMP: runnerTemp,
  };

  return {
    cwd,
    plan: () => {
      runCiImpact(['plan'], { cwd, environment });
      const saved = readFileSync(join(runnerTemp, 'ankh-ci-impact-plan.json'), 'utf8');
      return (JSON.parse(saved) as ReturnType<typeof planCiImpact>).unit;
    },
    run: async () => {
      runCiImpact(['unit'], { cwd, environment });
      const log = await readFile(logPath, 'utf8').catch(() => '');
      return log.split('\n').filter(Boolean);
    },
  };
}

async function commit(cwd: string, path?: string, content = ''): Promise<void> {
  if (path !== undefined) await write(cwd, path, content);
  git(cwd, 'add', '.');
  git(cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'x');
}

async function write(cwd: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(cwd, path)), { recursive: true });
  await writeFile(join(cwd, path), content);
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}
