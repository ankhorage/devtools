import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { inspectPackageManifest, syncPackageManifest } from './index.js';

const temporaryDirectories: string[] = [];

const expectedScriptNames = [
  'build',
  'devtools:changeset:create',
  'devtools:changeset:status',
  'devtools:changeset:version',
  'devtools:fallow:check',
  'devtools:format:apply',
  'devtools:format:check',
  'devtools:knip:check',
  'devtools:lint:apply',
  'devtools:lint:check',
  'docs',
  'test',
  'test:2',
  'test:10',
  'typecheck',
];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

test('orders standalone TypeScript scripts after complete manifest synchronization', async () => {
  const target = await createStandaloneTypeScriptFixtureAsync();
  expect(await syncPackageManifest(target, '2.3.4', { dryRun: false })).toMatchObject({
    action: 'updated',
  });

  const manifest = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  const scripts = manifest.scripts as Record<string, unknown>;
  expect(Object.keys(scripts)).toEqual(expectedScriptNames);
  expect(scripts).toMatchObject({
    build: 'tsc -p tsconfig.build.json',
    'devtools:changeset:create': 'ankh devtools changeset create',
    'devtools:changeset:status': 'ankh devtools changeset status',
    'devtools:changeset:version': 'ankh devtools changeset version',
    'devtools:format:apply': 'ankh devtools format apply',
    'devtools:format:check': 'ankh devtools format check',
    'devtools:fallow:check': 'ankh devtools fallow check',
    'devtools:knip:check': 'ankh devtools knip check',
    'devtools:lint:apply': 'ankh devtools lint apply',
    'devtools:lint:check': 'ankh devtools lint check',
    docs: 'paradox',
    test: 'custom test',
    'test:2': 'bun test two',
    'test:10': 'bun test ten',
    typecheck: 'tsc --noEmit -p tsconfig.json',
  });
  expect(await inspectPackageManifest(target, '2.3.4')).toMatchObject({ state: 'current' });
});

test('places Bun runtime fields in the canonical manifest order', async () => {
  const target = await mkdtemp('/tmp/devtools-package-manifest-runtime-order-');
  temporaryDirectories.push(target);
  await writeFile(
    join(target, 'package.json'),
    `${JSON.stringify(
      {
        devDependencies: { typescript: '^6.0.0' },
        main: './dist/index.js',
        name: 'fixture',
      },
      null,
      2,
    )}\n`,
  );

  await syncPackageManifest(target, '2.3.4', { dryRun: false });

  const manifest = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  const manifestKeys = Object.keys(manifest);
  const developmentDependencyKeys = Object.keys(
    manifest.devDependencies as Record<string, unknown>,
  );
  expect(manifestKeys.indexOf('packageManager')).toBe(manifestKeys.indexOf('main') - 1);
  expect(developmentDependencyKeys.indexOf('@types/bun')).toBe(
    developmentDependencyKeys.indexOf('typescript') - 1,
  );
});

test('reports a repository-owned namespace conflict before writing the manifest', async () => {
  const target = await mkdtemp('/tmp/devtools-package-manifest-conflict-');
  temporaryDirectories.push(target);
  await writeFile(
    join(target, 'package.json'),
    `${JSON.stringify({ name: 'fixture', scripts: { format: 'bun run format:custom' } }, null, 2)}\n`,
  );

  await syncPackageManifest(target, '2.3.4', { dryRun: false }).then(
    () => {
      throw new Error('Expected the namespace conflict to reject synchronization.');
    },
    (error: unknown) =>
      expect(error).toHaveProperty(
        'message',
        'Repository-owned scripts conflict with the Devtools namespace migration: format. Rename or remove them before synchronizing.',
      ),
  );
  expect(await readFile(join(target, 'package.json'), 'utf8')).toContain('bun run format:custom');
});

/*** Create a standalone TypeScript fixture with Changesets and custom scripts. */
async function createStandaloneTypeScriptFixtureAsync(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-package-manifest-');
  temporaryDirectories.push(target);
  await mkdir(join(target, '.changeset'));
  await mkdir(join(target, 'src'));
  await writeFile(join(target, '.changeset/config.json'), '{}\n');
  await writeFile(join(target, 'src/index.ts'), 'export {};\n');
  await writeFile(
    join(target, 'package.json'),
    `${JSON.stringify(
      {
        name: 'fixture',
        scripts: { test: 'custom test', 'test:2': 'bun test two', 'test:10': 'bun test ten' },
      },
      null,
      2,
    )}\n`,
  );
  return target;
}
