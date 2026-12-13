import { lstat, mkdir, mkdtemp, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it, test } from 'bun:test';

import {
  inspectManagedFiles,
  type ManagedFileDefinition,
  resolveManagedTargetDirectory,
  syncManagedFiles,
} from './managedFiles.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

describe('managed file synchronization', () => {
  it('creates, updates, preserves unrelated files, and becomes idempotent', async () => {
    const fixture = await createFixture();
    await writeFile(join(fixture.target, 'unrelated.txt'), 'keep me\n');

    expect(await inspectManagedFiles(fixture.target, fixture.definitions)).toEqual([
      { relativePath: '.managed/example.txt', state: 'missing' },
    ]);
    expect(await syncManagedFiles(fixture.target, fixture.definitions, { dryRun: false })).toEqual([
      { action: 'created', relativePath: '.managed/example.txt' },
    ]);
    expect(await readFile(join(fixture.target, '.managed/example.txt'), 'utf8')).toBe(
      'canonical\n',
    );
    expect(await readFile(join(fixture.target, 'unrelated.txt'), 'utf8')).toBe('keep me\n');

    await writeFile(join(fixture.target, '.managed/example.txt'), 'outdated\n');
    expect(await syncManagedFiles(fixture.target, fixture.definitions, { dryRun: false })).toEqual([
      { action: 'updated', relativePath: '.managed/example.txt' },
    ]);
    expect(await syncManagedFiles(fixture.target, fixture.definitions, { dryRun: false })).toEqual([
      { action: 'unchanged', relativePath: '.managed/example.txt' },
    ]);
  });

  it('reports dry-run actions without writing files', async () => {
    const fixture = await createFixture();

    expect(await syncManagedFiles(fixture.target, fixture.definitions, { dryRun: true })).toEqual([
      { action: 'would-create', relativePath: '.managed/example.txt' },
    ]);
    expect(await inspectManagedFiles(fixture.target, fixture.definitions)).toEqual([
      { relativePath: '.managed/example.txt', state: 'missing' },
    ]);
  });

  it('defaults targets to cwd and rejects invalid targets', async () => {
    const fixture = await createFixture();
    expect(await resolveManagedTargetDirectory(fixture.target, undefined)).toBe(fixture.target);

    let thrownError: unknown;
    try {
      await resolveManagedTargetDirectory(fixture.target, 'does-not-exist');
    } catch (error) {
      thrownError = error;
    }

    if (!(thrownError instanceof Error)) {
      throw new Error('Expected resolveManagedTargetDirectory to throw an Error.');
    }
    expect(thrownError.message).toContain('Target directory does not exist');
  });
});

test('managed symbolic links are created, inspected, and repaired deterministically', async () => {
  const fixture = await createFixture();
  const definitions: readonly ManagedFileDefinition[] = [
    {
      relativePath: 'AGENT-ALIAS.md',
      symlinkTarget: 'AGENTS.md',
    },
  ];
  await writeFile(join(fixture.target, 'AGENTS.md'), 'canonical agent instructions\n');

  expect(await inspectManagedFiles(fixture.target, definitions)).toEqual([
    { relativePath: 'AGENT-ALIAS.md', state: 'missing' },
  ]);
  expect(await syncManagedFiles(fixture.target, definitions, { dryRun: false })).toEqual([
    { action: 'created', relativePath: 'AGENT-ALIAS.md' },
  ]);
  expect((await lstat(join(fixture.target, 'AGENT-ALIAS.md'))).isSymbolicLink()).toBe(true);
  expect(await readlink(join(fixture.target, 'AGENT-ALIAS.md'))).toBe('AGENTS.md');

  await rm(join(fixture.target, 'AGENT-ALIAS.md'));
  await writeFile(join(fixture.target, 'AGENT-ALIAS.md'), 'copied instead of linked\n');
  expect(await inspectManagedFiles(fixture.target, definitions)).toEqual([
    { relativePath: 'AGENT-ALIAS.md', state: 'outdated' },
  ]);
  expect(await syncManagedFiles(fixture.target, definitions, { dryRun: true })).toEqual([
    { action: 'would-update', relativePath: 'AGENT-ALIAS.md' },
  ]);
  expect(await syncManagedFiles(fixture.target, definitions, { dryRun: false })).toEqual([
    { action: 'updated', relativePath: 'AGENT-ALIAS.md' },
  ]);
  expect(await readlink(join(fixture.target, 'AGENT-ALIAS.md'))).toBe('AGENTS.md');
  expect(await syncManagedFiles(fixture.target, definitions, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: 'AGENT-ALIAS.md' },
  ]);
});

test('create-only managed files preserve repository-owned edits', async () => {
  const fixture = await createFixture();
  const definitions = fixture.definitions.map((definition) => ({
    ...definition,
    mode: 'create-only' as const,
  }));

  await syncManagedFiles(fixture.target, definitions, { dryRun: false });
  await writeFile(join(fixture.target, '.managed/example.txt'), 'custom\n');
  expect(await inspectManagedFiles(fixture.target, definitions)).toEqual([
    { relativePath: '.managed/example.txt', state: 'current' },
  ]);
  expect(await syncManagedFiles(fixture.target, definitions, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: '.managed/example.txt' },
  ]);
  expect(await readFile(join(fixture.target, '.managed/example.txt'), 'utf8')).toBe('custom\n');
});

test('rendered managed files can derive canonical content from the target repository', async () => {
  const fixture = await createFixture();
  const definitions: readonly ManagedFileDefinition[] = [
    {
      relativePath: '.managed/rendered.txt',
      render: (targetDirectory) => `target=${targetDirectory}\n`,
    },
  ];

  await syncManagedFiles(fixture.target, definitions, { dryRun: false });
  expect(await readFile(join(fixture.target, '.managed/rendered.txt'), 'utf8')).toBe(
    `target=${fixture.target}\n`,
  );
});

test('conditionally managed files exist only while their repository trait applies', async () => {
  const fixture = await createFixture();
  let isApplicable = true;
  const definitions: readonly ManagedFileDefinition[] = fixture.definitions.map((definition) => ({
    ...definition,
    isApplicable: () => isApplicable,
  }));

  await syncManagedFiles(fixture.target, definitions, { dryRun: false });
  isApplicable = false;

  expect(await inspectManagedFiles(fixture.target, definitions)).toEqual([
    { relativePath: '.managed/example.txt', state: 'obsolete' },
  ]);
  expect(await syncManagedFiles(fixture.target, definitions, { dryRun: true })).toEqual([
    { action: 'would-remove', relativePath: '.managed/example.txt' },
  ]);
  expect(await syncManagedFiles(fixture.target, definitions, { dryRun: false })).toEqual([
    { action: 'removed', relativePath: '.managed/example.txt' },
  ]);
  expect(await Bun.file(join(fixture.target, '.managed/example.txt')).exists()).toBe(false);
  expect(await inspectManagedFiles(fixture.target, definitions)).toEqual([]);
});

async function createFixture(): Promise<{
  readonly definitions: readonly ManagedFileDefinition[];
  readonly target: string;
}> {
  const root = await mkdtemp('/tmp/devtools-managed-files-');
  temporaryDirectories.push(root);
  const canonical = join(root, 'canonical.txt');
  const target = join(root, 'target');
  await Bun.write(canonical, 'canonical\n');
  await mkdir(target);
  await writeFile(join(target, '.keep'), '');

  return {
    definitions: [
      {
        relativePath: '.managed/example.txt',
        sourceUrl: pathToFileURL(canonical),
      },
    ],
    target,
  };
}
