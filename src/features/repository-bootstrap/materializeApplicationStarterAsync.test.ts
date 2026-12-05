import { expect, test } from 'bun:test';

import { planApplicationInfrastructure } from './materializeApplicationStarterAsync.js';

test('defaults application infrastructure to the released no-infrastructure plan', () => {
  const plan = planApplicationInfrastructure(undefined);

  expect(plan.mode).toBe('none');
  expect(plan.diagnostics).toEqual([]);
  expect(plan.providerGroups.length).toBeGreaterThan(0);
});

test('rejects incomplete infrastructure input rather than inventing provider configuration', () => {
  expect(() => planApplicationInfrastructure(JSON.stringify({ deployment: {} }))).toThrow(
    'Provide environment.deployment.compute',
  );
});

test('rejects non-object infrastructure input before it reaches the planner', () => {
  expect(() => planApplicationInfrastructure('[]')).toThrow(
    '--infrastructure-config must be a JSON object.',
  );
});
