import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type CiImpactConfiguration,
  createCiImpactWorkflowOutput,
  planCiImpact,
  runCiImpact,
} from '../../ci-impact.js';

const directories: string[] = [];
const base = 'a'.repeat(40);
const web = { kind: 'e2e', paths: ['src/**'], script: 'test:e2e:web' } as const;
const ios = {
  execution: 'external',
  kind: 'e2e',
  paths: ['src/native/**'],
  script: 'test:e2e:ios',
} as const;
const scripts = {
  'test:e2e': 'echo aggregate',
  'test:e2e:ios': 'echo ios',
  'test:e2e:web': 'echo web',
};
const configuration: CiImpactConfiguration = { complete: { e2e: true }, suites: [web, ios] };

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true })),
  );
});

test('keeps individual decisions for managed and external suites', () => {
  const jobsFor = (file: string) =>
    createCiImpactWorkflowOutput(planCiImpact([file], scripts, configuration, base), configuration)
      .jobs;

  expect(jobsFor('src/web.ts')[web.script].state).toBe('selected');
  expect(jobsFor('src/web.ts')[ios.script].state).toBe('skipped');
  expect(jobsFor('src/native/a.ts')[ios.script].state).toBe('selected');
  expect(jobsFor('docs/a.md')[ios.script].state).toBe('skipped');
  expect(jobsFor('unmapped.ts')[ios.script].state).toBe('full');
});

test('replaces the aggregate script in full runs of a delegating family', () => {
  for (const files of [null, ['package.json'], ['unmapped.ts']]) {
    const { e2e } = planCiImpact(files, scripts, configuration, base);

    expect(e2e.mode).toBe('full');
    expect(e2e.scripts).toEqual([web.script, ios.script]);
    expect(e2e.externalScripts).toEqual([ios.script]);
  }
});

test('keeps the standalone script of a delegating smoke family', () => {
  const smoke = { ...ios, kind: 'smoke', script: 'test:smoke:ios' } as const;
  const plan = planCiImpact(
    null,
    { 'test:smoke': 'echo all', 'test:smoke:ios': 'echo ios', 'test:standalone': 'echo alone' },
    { complete: { smoke: true }, suites: [smoke] },
    base,
  );

  expect(plan.smoke.scripts).toEqual([smoke.script, 'test:standalone']);
  expect(plan.smoke.externalScripts).toEqual([smoke.script]);
});

test('delegates nothing without a complete and valid mapping', () => {
  const invalid: readonly unknown[] = [
    { suites: [web, ios] },
    { complete: { e2e: true }, suites: [web, { ...ios, execution: 'extrenal' }] },
    { complete: { e2e: true }, suites: [web, { ...ios, paths: [] }] },
    { complete: { e2e: true }, suites: [web, ios, ios] },
    { complete: { e2e: true }, suites: [web, ios, { ...ios, kind: 'smoke' }] },
  ];
  for (const declaration of invalid) {
    const { e2e } = planCiImpact(
      ['src/web.ts'],
      scripts,
      declaration as CiImpactConfiguration,
      base,
    );

    expect(e2e.mode).toBe('full');
    expect(e2e.scripts).toEqual(['test:e2e']);
    expect(e2e.externalScripts).toBeUndefined();
  }
});

test('executes only managed scripts in the managed job', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'devtools-ci-impact-external-'));
  directories.push(cwd);
  const record = (name: string) => `echo ${name} >> ran.txt`;
  await writeFile(
    join(cwd, 'package.json'),
    JSON.stringify({
      ankh: { ciImpact: configuration },
      scripts: {
        'test:e2e': record('aggregate'),
        'test:e2e:ios': record('ios'),
        'test:e2e:web': record('web'),
      },
    }),
  );
  const context = { cwd, environment: { RUNNER_TEMP: cwd } };

  runCiImpact(['plan'], context);
  runCiImpact(['e2e'], context);

  expect(await readFile(join(cwd, 'ran.txt'), 'utf8')).toBe('web\n');
});
