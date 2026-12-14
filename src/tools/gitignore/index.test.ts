import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  inspectManagedFiles,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';

import { gitignoreManagedFiles } from './index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

test('synchronizes tool caches while preserving repository-owned ignore entries', async () => {
  const target = await createTarget();
  const gitignorePath = join(target, '.gitignore');
  await writeFile(
    gitignorePath,
    ['node_modules/', 'docs/', '/paradox', '!docs/keep.md', 'custom/', ''].join('\n'),
  );

  expect(await inspectManagedFiles(target, gitignoreManagedFiles)).toEqual([
    { relativePath: '.gitignore', state: 'outdated' },
  ]);
  expect(await syncManagedFiles(target, gitignoreManagedFiles, { dryRun: true })).toEqual([
    { action: 'would-update', relativePath: '.gitignore' },
  ]);
  expect(await syncManagedFiles(target, gitignoreManagedFiles, { dryRun: false })).toEqual([
    { action: 'updated', relativePath: '.gitignore' },
  ]);
  expect(await readFile(gitignorePath, 'utf8')).toBe(
    [
      'node_modules/',
      '/paradox',
      '!docs/keep.md',
      'custom/',
      '.eslintcache',
      'node_modules/.cache/prettier/.prettier-cache',
      '',
    ].join('\n'),
  );
  expect(await syncManagedFiles(target, gitignoreManagedFiles, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: '.gitignore' },
  ]);
});

test('creates the minimal gitignore without mutating a dry run', async () => {
  const target = await createTarget();

  expect(await inspectManagedFiles(target, gitignoreManagedFiles)).toEqual([
    { relativePath: '.gitignore', state: 'missing' },
  ]);
  expect(await syncManagedFiles(target, gitignoreManagedFiles, { dryRun: true })).toEqual([
    { action: 'would-create', relativePath: '.gitignore' },
  ]);
  expect(await Bun.file(join(target, '.gitignore')).exists()).toBe(false);
  expect(await syncManagedFiles(target, gitignoreManagedFiles, { dryRun: false })).toEqual([
    { action: 'created', relativePath: '.gitignore' },
  ]);
  expect(await readFile(join(target, '.gitignore'), 'utf8')).toBe(
    'node_modules\ndist\n.eslintcache\nnode_modules/.cache/prettier/.prettier-cache\n',
  );
});

async function createTarget(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-gitignore-');
  temporaryDirectories.push(target);
  return target;
}
