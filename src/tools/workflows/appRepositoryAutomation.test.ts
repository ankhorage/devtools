import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  inspectManagedFiles,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';

import { workflowManagedFiles } from './index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

test('bootstraps app repository automation without package release workflow', async () => {
  const target = await createTarget();

  const results = await syncManagedFiles(target, workflowManagedFiles, { dryRun: false });

  expect(results.map(({ relativePath }) => relativePath)).toEqual([
    '.github/workflows/ci.yml',
    '.github/scripts/ci-impact.ts',
  ]);
  expect(await Bun.file(join(target, '.github/workflows/release.yml')).exists()).toBe(false);
});

test('manages the package release workflow only for Changesets repositories', async () => {
  const target = await createTarget();
  const releasePath = join(target, '.github/workflows/release.yml');

  await mkdir(join(target, '.changeset'), { recursive: true });
  await writeFile(join(target, '.changeset/config.json'), '{}\n');
  await syncManagedFiles(target, workflowManagedFiles, { dryRun: false });
  expect(await Bun.file(releasePath).exists()).toBe(true);

  await rm(join(target, '.changeset'), { recursive: true });
  expect(await inspectManagedFiles(target, workflowManagedFiles)).toContainEqual({
    relativePath: '.github/workflows/release.yml',
    state: 'obsolete',
  });
  await syncManagedFiles(target, workflowManagedFiles, { dryRun: false });
  expect(await Bun.file(releasePath).exists()).toBe(false);
});

async function createTarget(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-app-repository-automation-');
  temporaryDirectories.push(target);
  return target;
}
