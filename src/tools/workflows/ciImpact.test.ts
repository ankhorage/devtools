import { expect, test } from 'bun:test';

import { createCiImpactWorkflowOutput, planCiImpact } from '../../ci-impact.js';

const base = 'a'.repeat(40);
const scripts = {
  test: 'bun test',
  'test:e2e': 'playwright test',
  'test:e2e:auth': 'playwright test e2e/auth',
  'test:e2e:catalog': 'playwright test e2e/catalog',
  'test:e2e:shared': 'playwright test e2e/shared',
  'test:smoke': 'bun test ./smoke',
  'test:smoke:auth': 'bun test ./smoke/auth',
} as const;
const config = {
  complete: { e2e: true, smoke: true },
  suites: [
    { kind: 'e2e', paths: ['src/features/auth/**', 'e2e/auth/**'], script: 'test:e2e:auth' },
    { kind: 'e2e', paths: ['src/features/catalog/**'], script: 'test:e2e:catalog' },
    { kind: 'smoke', paths: ['src/features/auth/**'], script: 'test:smoke:auth' },
  ],
} as const;

test('documentation-only changes skip unit, E2E and smoke suites', () => {
  const result = planCiImpact(['docs/guide.md', '.changeset/ci.md'], scripts, config, base);
  expect(result.unit.mode).toBe('skip');
  expect(result.e2e.mode).toBe('skip');
  expect(result.smoke.mode).toBe('skip');
});

test('isolated source changes select Bun graph and explicitly owned E2E and smoke suites', () => {
  const result = planCiImpact(['src/features/auth/login.ts'], scripts, config, base);
  expect(result.unit).toEqual({
    mode: 'changed',
    reason: 'Bun transitive import graph',
    scripts: ['test'],
  });
  expect(result.e2e.scripts).toEqual(['test:e2e:auth']);
  expect(result.e2e.mode).toBe('scoped');
  expect(result.smoke.scripts).toEqual(['test:smoke:auth']);
  expect(result.smoke.mode).toBe('scoped');
});

test('configured Bun roots and supported flags select directly without rerunning a test-script build', () => {
  const result = planCiImpact(
    ['src/calendar/calendar.ts'],
    {
      ...scripts,
      test: 'bun run build && bun test src examples/grid-workspaces/time examples/grid-workspaces/plugins --isolate',
    },
    {
      ...config,
      unit: {
        flags: ['--isolate'],
        roots: ['src', 'examples/grid-workspaces/time', 'examples/grid-workspaces/plugins'],
      },
    },
    base,
  );

  expect(result.unit).toEqual({
    bunTest: {
      flags: ['--isolate'],
      roots: ['src', 'examples/grid-workspaces/time', 'examples/grid-workspaces/plugins'],
    },
    mode: 'changed',
    reason: 'Configured Bun transitive import graph',
    scripts: ['test'],
  });
});

test('source shared by several suites schedules all dependent E2E suites', () => {
  const result = planCiImpact(
    ['src/features/auth/login.ts', 'src/features/catalog/search.ts'],
    scripts,
    config,
    base,
  );
  expect(result.e2e.mode).toBe('scoped');
  expect(result.e2e.scripts).toEqual(['test:e2e:auth', 'test:e2e:catalog']);
  expect(result.smoke.mode).toBe('full');
});

test('intentional overlapping suite ownership selects every affected suite', () => {
  const overlapping = {
    ...config,
    suites: [
      ...config.suites,
      { kind: 'e2e' as const, paths: ['src/features/auth/**'], script: 'test:e2e:shared' },
    ],
  };

  const result = planCiImpact(['src/features/auth/login.ts'], scripts, overlapping, base);
  expect(result.e2e).toEqual({
    mode: 'scoped',
    reason: 'Explicit complete suite mapping',
    scripts: ['test:e2e:auth', 'test:e2e:shared'],
  });
});

test('mixed documentation and source changes retain safe suite selection', () => {
  const result = planCiImpact(
    ['src/features/auth/login.ts', 'docs/guide.md', '.changeset/ci.md'],
    scripts,
    config,
    base,
  );

  expect(result.e2e.scripts).toEqual(['test:e2e:auth']);
  expect(result.e2e.mode).toBe('scoped');
  expect(result.smoke.scripts).toEqual(['test:smoke:auth']);
  expect(result.smoke.mode).toBe('scoped');
});

test('unknown source impact triggers complete E2E and smoke suites', () => {
  const result = planCiImpact(['src/utils/shared.ts'], scripts, config, base);
  expect(result.unit.mode).toBe('changed');
  expect(result.e2e).toEqual({
    mode: 'full',
    reason: 'Ambiguous or unmapped changed file',
    scripts: ['test:e2e'],
  });
  expect(result.smoke.scripts).toEqual(['test:smoke']);
});

test('public workflow output selects individual scripts without an inferred pass', () => {
  const output = createCiImpactWorkflowOutput(
    planCiImpact(['src/features/auth/login.ts'], scripts, config, base),
    config,
  );

  expect(output).toMatchObject({
    jobs: {
      'test:e2e:auth': {
        fallback: false,
        reason: 'Explicit complete suite mapping',
        state: 'selected',
      },
      'test:e2e:catalog': {
        fallback: false,
        reason: 'Explicit complete suite mapping',
        state: 'skipped',
      },
      'test:smoke:auth': {
        fallback: false,
        reason: 'Explicit complete suite mapping',
        state: 'selected',
      },
    },
    version: 1,
  });
});

test('public workflow output marks every declared script as a full fallback when mapping is unsafe', () => {
  const output = createCiImpactWorkflowOutput(planCiImpact(null, scripts, config, ''), config);

  expect(output.jobs).toEqual({
    'test:e2e:auth': {
      fallback: true,
      reason: 'Unsafe or unavailable diff',
      state: 'full',
    },
    'test:e2e:catalog': {
      fallback: true,
      reason: 'Unsafe or unavailable diff',
      state: 'full',
    },
    'test:smoke:auth': {
      fallback: true,
      reason: 'Unsafe or unavailable diff',
      state: 'full',
    },
  });
});

test('unmapped ownership and configuration files retain the complete fallback', () => {
  expect(planCiImpact(['src/utils/shared.ts'], scripts, config, base).e2e.mode).toBe('full');
  expect(planCiImpact(['src/runtime.config.ts'], scripts, config, base).smoke.mode).toBe('full');
  expect(planCiImpact(['yarn.lock'], scripts, config, base).e2e.mode).toBe('full');
});

test('global metadata, setup and workflow changes trigger complete suites', () => {
  for (const path of [
    'package.json',
    'bun.lock',
    '.github/workflows/ci.yml',
    '.agents/skills/ankhorage-coding-rules/SKILL.md',
    'scripts/setup.ts',
  ]) {
    const result = planCiImpact([path], scripts, config, base);
    expect(result.unit.mode).toBe('full');
    expect(result.e2e.mode).toBe('full');
    expect(result.smoke.mode).toBe('full');
  }
});

test('missing or invalid diff fails closed and runs all declared suites', () => {
  const result = planCiImpact(null, scripts, config, '');
  expect(result.unit.mode).toBe('full');
  expect(result.e2e.mode).toBe('full');
  expect(result.smoke.mode).toBe('full');
});

test('absent or incomplete mapping never prunes E2E and smoke suites', () => {
  const file = ['src/features/auth/login.ts'];
  expect(planCiImpact(file, scripts, undefined, base).e2e.mode).toBe('full');
  expect(
    planCiImpact(file, scripts, { ...config, complete: { e2e: false, smoke: false } }, base).smoke
      .mode,
  ).toBe('full');
});

test('other unit runners are not silently interpreted as Bun tests', () => {
  const result = planCiImpact(
    ['src/features/auth/login.ts'],
    {
      ...scripts,
      test: 'vitest run',
    },
    config,
    base,
  );
  expect(result.unit.mode).toBe('full');
});

test('invalid configured Bun selection retains the full test-script fallback', () => {
  const result = planCiImpact(
    ['src/features/auth/login.ts'],
    { ...scripts, test: 'bun run build && bun test src --isolate' },
    { ...config, unit: { flags: ['--preload=unsafe.ts'], roots: ['src'] } },
    base,
  );

  expect(result.unit).toEqual({
    mode: 'full',
    reason: 'Unrecognized test runner',
    scripts: ['test'],
  });
});

test('repositories without test scripts omit absent checks', () => {
  const result = planCiImpact(['src/features/auth/login.ts'], {}, undefined, base);
  expect(result.unit.mode).toBe('skip');
  expect(result.e2e.mode).toBe('skip');
  expect(result.smoke.mode).toBe('skip');
});
