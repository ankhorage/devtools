import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { isRecord } from '@ankhorage/utility/object';

import { init } from './init.js';

const temporaryDirectories: string[] = [];

const operations = {
  publishBootstrapRepositoryAsync: () => Promise.resolve(),
  runBootstrapScriptsAsync: () => Promise.resolve(),
  runRepositoryCommand: () => Promise.resolve({ exitCode: 0 }),
};

/*** Provide complete explicit inputs for a package whose kind and description vary per test. */
function packageArguments(kind: string, extra: readonly string[] = []): readonly string[] {
  return [
    '--copyright-owner',
    'Example Owner',
    '--description',
    'One description',
    '--keywords',
    'example',
    '--kind',
    kind,
    '--license',
    'MIT',
    '--name',
    '@example/one-description',
    '--project-type',
    'package',
    '--release-profile',
    'npm',
    '--repository',
    'example/one-description',
    '--title',
    'One description',
    ...extra,
  ];
}

test('prints usage for --help without creating files', async () => {
  const target = await createEmptyTargetAsync();
  const output: string[] = [];

  const result = await init(['--help'], {
    cwd: target,
    writeStderr: () => undefined,
    writeStdout: (text: string) => output.push(text),
  });

  expect(result).toEqual({ exitCode: 0 });
  expect(output.join('')).toContain('Usage: ankh devtools init');
  expect(await Bun.file(join(target, 'package.json')).exists()).toBe(false);
});

test('rejects an invalid package name before creating any file', async () => {
  const target = await createEmptyTargetAsync();
  const errors: string[] = [];
  const arguments_ = packageArguments('library').map((value) =>
    value === '@example/one-description' ? 'Ankhorage Image' : value,
  );

  const result = await init(arguments_, {
    cwd: target,
    writeStderr: (text: string) => errors.push(text),
    writeStdout: () => undefined,
  });

  expect(result).toEqual({ exitCode: 1 });
  expect(errors.join('')).toContain('Invalid --name');
  expect(await Bun.file(join(target, 'package.json')).exists()).toBe(false);
});

test('uses one description for summary and purpose while preserving explicit metadata', async () => {
  const target = await createEmptyTargetAsync();
  const metadataArguments: (readonly string[])[] = [];
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init(
    packageArguments('library', ['--purpose', 'Explicit purpose.']),
    context,
    {
      ...operations,
      runRepositoryMetadataCommandAsync: (_operation, args) => {
        metadataArguments.push(args);
        return Promise.resolve({ exitCode: 0 });
      },
    },
  );

  expect(result).toEqual({ exitCode: 0 });
  const [forwarded] = metadataArguments;
  expect(forwarded[forwarded.indexOf('--summary') + 1]).toBe('One description');
  expect(forwarded[forwarded.indexOf('--purpose') + 1]).toBe('Explicit purpose.');
});

test('generates library side-effect, engine and export-condition defaults', async () => {
  const target = await createEmptyTargetAsync();
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  const result = await init(packageArguments('library'), context, {
    ...operations,
    runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
  });

  const manifest: unknown = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'));
  expect(result).toEqual({ exitCode: 0 });
  expect(isRecord(manifest) && manifest.sideEffects).toBe(false);
  expect(isRecord(manifest) && isRecord(manifest.engines) && manifest.engines.node).toMatch(
    /^\d+\.x$/u,
  );
  expect(
    isRecord(manifest) && isRecord(manifest.exports)
      ? Object.keys(manifest.exports['.'] as object)
      : [],
  ).toEqual(['types', 'default']);
});

test('does not mark non-library packages as side-effect free', async () => {
  const target = await createEmptyTargetAsync();
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  await init(packageArguments('tooling'), context, {
    ...operations,
    runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
  });

  const manifest: unknown = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'));
  expect(isRecord(manifest) && 'sideEffects' in manifest).toBe(false);
});

async function createEmptyTargetAsync(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-bootstrap-fresh-');
  temporaryDirectories.push(target);
  return target;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});
