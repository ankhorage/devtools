import { expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  materializeApplicationStarterAsync,
  planApplicationInfrastructure,
} from './materializeApplicationStarterAsync.js';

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

test('materializes validated infrastructure and returns exact provider package identities', async () => {
  const targetDirectory = await mkdtemp(join(tmpdir(), 'devtools-starter-infrastructure-'));
  try {
    const materialized = await materializeApplicationStarterAsync({
      infrastructure: planApplicationInfrastructure(
        JSON.stringify({
          deployment: { compute: { provider: 'local' }, runtime: { provider: 'minikube' } },
        }),
      ),
      name: '@example/configured-application',
      projectSlug: 'configured-application',
      resolvePackageVersionAsync: () => Promise.resolve('1.2.3'),
      targetDirectory,
      uiFramework: 'none',
      version: '0.1.0',
    });

    expect(materialized.files).toContain('ankh.infra.json');
    expect(materialized.packageDependencies).not.toHaveLength(0);
    expect(materialized.packageDependencies.every(({ version }) => version === '1.2.3')).toBe(true);
    expect(JSON.parse(await readFile(join(targetDirectory, 'ankh.infra.json'), 'utf8'))).toEqual({
      environments: {
        local: {
          deployment: { compute: { provider: 'local' }, runtime: { provider: 'minikube' } },
        },
      },
      modules: {},
    });
  } finally {
    await rm(targetDirectory, { force: true, recursive: true });
  }
});

test('materializes the ZORA application through the local Projects repository and cleans up its workspace', async () => {
  const targetDirectory = await mkdtemp(join(tmpdir(), 'devtools-starter-zora-'));
  const workspacesBefore = await listProjectWorkspacesAsync();
  try {
    const materialized = await materializeApplicationStarterAsync({
      infrastructure: planApplicationInfrastructure(undefined),
      name: '@example/zora-application',
      projectSlug: 'zora-application',
      resolvePackageVersionAsync: () => Promise.resolve('1.2.3'),
      targetDirectory,
      uiFramework: 'zora',
      version: '0.1.0',
    });

    expect(materialized.files.length).toBeGreaterThan(0);
    expect(await listProjectWorkspacesAsync()).toEqual(workspacesBefore);
  } finally {
    await rm(targetDirectory, { force: true, recursive: true });
  }
});

/*** List temporary Projects workspaces so tests can prove cleanup. */
async function listProjectWorkspacesAsync(): Promise<readonly string[]> {
  const entries = await readdir(tmpdir());
  return entries.filter((entry) => entry.startsWith('ankhorage-devtools-projects-')).sort();
}
