import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import {
  inspectManagedFiles,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';

import { vscodeManagedFiles } from './index.js';

const targets: string[] = [];

afterEach(async () => {
  await Promise.all(
    targets.splice(0).map((target) => rm(target, { force: true, recursive: true })),
  );
});

test('synchronizes the universal Bun launch configuration', async () => {
  const target = await mkdtemp(join(tmpdir(), 'devtools-vscode-'));
  targets.push(target);
  const launch = join(target, '.vscode/launch.json');

  expect(await syncManagedFiles(target, vscodeManagedFiles, { dryRun: true })).toContainEqual({
    action: 'would-create',
    relativePath: '.vscode/launch.json',
  });
  expect(await Bun.file(launch).exists()).toBe(false);
  await syncManagedFiles(target, vscodeManagedFiles, { dryRun: false });
  const contents = await readFile(launch, 'utf8');
  expect(JSON.parse(contents)).toEqual({
    configurations: [
      {
        cwd: '${workspaceFolder}',
        name: 'Debug Active File with Bun',
        program: '${file}',
        request: 'launch',
        runtime: 'bun',
        type: 'bun',
      },
    ],
    version: '0.2.0',
  });
  expect(await readFile(join(target, '.vscode/settings.json'), 'utf8')).toContain(
    '"bun.debugTerminal.enabled": true',
  );
  expect(await inspectManagedFiles(target, vscodeManagedFiles)).toContainEqual({
    relativePath: '.vscode/launch.json',
    state: 'current',
  });
  await syncManagedFiles(target, vscodeManagedFiles, { dryRun: false });
  expect(await readFile(launch, 'utf8')).toBe(contents);
  const customized = contents.replace('Debug Active File with Bun', 'Repository debugger');
  await writeFile(launch, customized);
  expect(await inspectManagedFiles(target, vscodeManagedFiles)).toContainEqual({
    relativePath: '.vscode/launch.json',
    state: 'outdated',
  });
  expect(await syncManagedFiles(target, vscodeManagedFiles, { dryRun: true })).toContainEqual({
    action: 'would-update',
    relativePath: '.vscode/launch.json',
  });
  await syncManagedFiles(target, vscodeManagedFiles, { dryRun: false });
  expect(await readFile(launch, 'utf8')).toBe(contents);
});

test('preserves a repository-specific launch configuration in place', async () => {
  const target = await mkdtemp(join(tmpdir(), 'devtools-vscode-'));
  targets.push(target);
  const launch = join(target, '.vscode/launch.json');
  await syncManagedFiles(target, vscodeManagedFiles, { dryRun: false });
  const customized = (await readFile(launch, 'utf8')).replace('${file}', 'src/server.ts');
  await writeFile(launch, customized);
  await syncManagedFiles(target, vscodeManagedFiles, { dryRun: false });
  expect(await readFile(launch, 'utf8')).toBe(customized);
});
