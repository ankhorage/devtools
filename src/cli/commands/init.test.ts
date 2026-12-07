import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord } from '@ankhorage/utility/object';
import { afterEach, expect, test } from 'bun:test';

import { init } from './init.js';

const temporaryDirectories: string[] = [];

test('never publishes when metadata or Sync validation fails', async () => {
  const target = await createTargetAsync();
  let publications = 0;
  let metadataCalls = 0;
  let syncCalls = 0;
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  for (const [metadataExitCode, syncExitCode] of [
    [0, 1],
    [1, 0],
  ]) {
    publications = 0;
    metadataCalls = 0;
    syncCalls = 0;
    const result = await init(publicationArguments, context, {
      publishBootstrapRepositoryAsync: () => {
        publications += 1;
        return Promise.resolve();
      },
      runRepositoryCommand: () => {
        syncCalls += 1;
        return Promise.resolve({ exitCode: syncExitCode });
      },
      runRepositoryMetadataCommandAsync: () => {
        metadataCalls += 1;
        return Promise.resolve({ exitCode: metadataExitCode });
      },
    });

    expect(result).toEqual({ exitCode: 1 });
    expect(metadataCalls).toBe(1);
    expect(syncCalls).toBe(1);
    expect(publications).toBe(0);
  }
});

test('initializes a genuinely empty directory from a selected SPDX license template', async () => {
  const target = await mkdtemp('/tmp/devtools-bootstrap-empty-');
  temporaryDirectories.push(target);
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init(
    [
      '--copyright-owner',
      'Example Owner',
      '--description',
      'A scoped package',
      '--keywords',
      'example',
      '--kind',
      'tooling',
      '--license',
      'MIT',
      '--name',
      '@example/scoped-package',
      '--purpose',
      'Exercise fresh bootstrap.',
      '--release-profile',
      'npm',
      '--repository',
      'example/scoped-package',
      '--summary',
      'Fresh bootstrap coverage.',
      '--title',
      'Scoped package',
    ],
    context,
    {
      publishBootstrapRepositoryAsync: () => Promise.resolve(),
      runBootstrapScriptsAsync: () => Promise.resolve(),
      runRepositoryCommand: () => Promise.resolve({ exitCode: 0 }),
      runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
    },
  );

  expect(result).toEqual({ exitCode: 0 });
  expect(await readFile(join(target, 'LICENSE'), 'utf8')).toContain('Example Owner');
  const manifest: unknown = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'));
  expect(isRecord(manifest) ? manifest : {}).toMatchObject({
    name: '@example/scoped-package',
    repository: { url: 'git+https://github.com/example/scoped-package.git' },
  });
});

test('preserves an explicitly supplied license file', async () => {
  const target = await mkdtemp('/tmp/devtools-bootstrap-license-file-');
  temporaryDirectories.push(target);
  await writeFile(join(target, 'custom-license.txt'), 'Copyright Example Owner\nCustom license\n');
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init(
    [
      '--copyright-owner',
      'Example Owner',
      '--description',
      'An explicit license file package',
      '--keywords',
      'example',
      '--kind',
      'tooling',
      '--license',
      'LicenseRef-Custom',
      '--license-file',
      'custom-license.txt',
      '--name',
      'explicit-license-package',
      '--purpose',
      'Exercise explicit license file handling.',
      '--project-type',
      'package',
      '--release-profile',
      'none',
      '--repository',
      'example/explicit-license-package',
      '--summary',
      'Explicit license file coverage.',
      '--title',
      'Explicit license file',
    ],
    context,
    {
      publishBootstrapRepositoryAsync: () => Promise.resolve(),
      runBootstrapScriptsAsync: () => Promise.resolve(),
      runRepositoryCommand: () => Promise.resolve({ exitCode: 0 }),
      runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
    },
  );

  expect(result).toEqual({ exitCode: 0 });
  expect(await readFile(join(target, 'LICENSE'), 'utf8')).toBe(
    'Copyright Example Owner\nCustom license\n',
  );
});

test('materializes the released ZORA application before managed bootstrap preserves its files', async () => {
  const target = await mkdtemp('/tmp/devtools-bootstrap-application-');
  temporaryDirectories.push(target);
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init(applicationArguments, context, {
    publishBootstrapRepositoryAsync: () => Promise.resolve(),
    runBootstrapScriptsAsync: () => Promise.resolve(),
    runRepositoryCommand: () => Promise.resolve({ exitCode: 0 }),
    runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
  });

  expect(result).toEqual({ exitCode: 0 });
  expect(await Bun.file(join(target, 'src', 'app', 'index.tsx')).exists()).toBe(true);
  expect(await Bun.file(join(target, 'src', 'index.ts')).exists()).toBe(false);
  const manifest = await readFile(join(target, 'package.json'), 'utf8');
  expect(manifest).toContain('"@ankhorage/zora"');
  expect(manifest).toContain('"name": "@example/application"');
});

test('materializes the released plain Expo application without ZORA', async () => {
  const target = await mkdtemp('/tmp/devtools-bootstrap-plain-expo-');
  temporaryDirectories.push(target);
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init(
    [
      '--copyright-owner',
      'Example Owner',
      '--description',
      'A generated plain Expo application',
      '--keywords',
      'example',
      '--kind',
      'application',
      '--license',
      'MIT',
      '--name',
      '@example/plain-application',
      '--purpose',
      'Exercise released plain Expo materialization.',
      '--release-profile',
      'none',
      '--repository',
      'example/plain-application',
      '--summary',
      'Plain Expo application bootstrap coverage.',
      '--title',
      'Plain Expo application',
      '--ui-framework',
      'none',
    ],
    context,
    {
      publishBootstrapRepositoryAsync: () => Promise.resolve(),
      runBootstrapScriptsAsync: () => Promise.resolve(),
      runRepositoryCommand: () => Promise.resolve({ exitCode: 0 }),
      runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
    },
  );

  expect(result).toEqual({ exitCode: 0 });
  expect(await Bun.file(join(target, 'app', 'index.tsx')).exists()).toBe(true);
  const manifest = await readFile(join(target, 'package.json'), 'utf8');
  expect(manifest).toContain('"expo"');
  expect(manifest).toContain('"name": "@example/plain-application"');
});

test('plans a fresh application dry run without materializing files', async () => {
  const target = await mkdtemp('/tmp/devtools-bootstrap-application-dry-run-');
  temporaryDirectories.push(target);
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init([...applicationArguments, '--dry-run'], context, {
    publishBootstrapRepositoryAsync: () => Promise.resolve(),
    runBootstrapScriptsAsync: () => Promise.resolve(),
    runRepositoryCommand: () => Promise.resolve({ exitCode: 0 }),
    runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
  });

  expect(result).toEqual({ exitCode: 0 });
  expect(await Bun.file(join(target, 'package.json')).exists()).toBe(false);
  expect(await Bun.file(join(target, 'app', 'index.tsx')).exists()).toBe(false);
  expect(await Bun.file(join(target, 'src', 'app', 'index.tsx')).exists()).toBe(false);
});

test('rejects incomplete infrastructure before bootstrap mutates the target or GitHub', async () => {
  const target = await mkdtemp('/tmp/devtools-bootstrap-infrastructure-');
  temporaryDirectories.push(target);
  let operations = 0;
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init(incompleteApplicationArguments, context, {
    publishBootstrapRepositoryAsync: () => {
      operations += 1;
      return Promise.resolve();
    },
    runBootstrapScriptsAsync: () => {
      operations += 1;
      return Promise.resolve();
    },
    runRepositoryCommand: () => {
      operations += 1;
      return Promise.resolve({ exitCode: 0 });
    },
    runRepositoryMetadataCommandAsync: () => {
      operations += 1;
      return Promise.resolve({ exitCode: 0 });
    },
  });

  expect(result).toEqual({ exitCode: 1 });
  expect(operations).toBe(0);
  expect(await Bun.file(join(target, 'package.json')).exists()).toBe(false);
});

const publicationArguments = [
  '--github-visibility',
  'public',
  '--publish-initial-git',
  '--reconcile-github',
  '--repository',
  'ankhorage/example',
] as const;

const incompleteApplicationArguments = [
  '--copyright-owner',
  'Example Owner',
  '--description',
  'A configured application',
  '--infrastructure-config',
  JSON.stringify({ deployment: {} }),
  '--keywords',
  'example',
  '--kind',
  'application',
  '--license',
  'MIT',
  '--name',
  '@example/configured-application',
  '--purpose',
  'Exercise incomplete infrastructure rejection.',
  '--release-profile',
  'none',
  '--repository',
  'example/configured-application',
  '--summary',
  'Incomplete infrastructure stays fail-closed.',
  '--title',
  'Incomplete application',
] as const;

const applicationArguments = [
  ['--copyright-owner', 'Example Owner'],
  ['--description', 'A generated application'],
  ['--keywords', 'example'],
  ['--kind', 'application'],
  ['--license', 'MIT'],
  ['--name', '@example/application'],
  ['--purpose', 'Exercise released application materialization.'],
  ['--release-profile', 'none'],
  ['--repository', 'example/application'],
  ['--summary', 'Application bootstrap coverage.'],
  ['--title', 'Application'],
].flat();

async function createTargetAsync(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-bootstrap-init-');
  temporaryDirectories.push(target);
  await mkdir(join(target, 'src'), { recursive: true });
  await writeFile(join(target, 'src/index.ts'), 'export {};\n');
  await writeFile(
    join(target, 'package.json'),
    JSON.stringify({ name: 'fixture', private: true, version: '0.1.0' }),
  );
  await writeFile(join(target, 'LICENSE'), 'Copyright Example\n');
  return target;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(async (path) => rm(path, { recursive: true })),
  );
});
