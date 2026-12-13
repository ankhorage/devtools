import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { inspectPackageManifest, syncPackageManifest } from './index.js';

const temporaryDirectories: string[] = [];

const expectedScriptNames = [
  'build',
  'changeset',
  'changeset:status',
  'docs',
  'format',
  'format:check',
  'knip:check',
  'lint',
  'lint:fix',
  'test',
  'test:2',
  'test:10',
  'typecheck',
  'version-packages',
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
    changeset: 'ankhorage-changeset',
    'changeset:status': 'ankhorage-changeset status --since=origin/main',
    docs: 'paradox',
    test: 'custom test',
    'test:2': 'bun test two',
    'test:10': 'bun test ten',
    typecheck: 'tsc --noEmit -p tsconfig.json',
    'version-packages': 'ankhorage-changeset version',
  });
  expect(await inspectPackageManifest(target, '2.3.4')).toMatchObject({ state: 'current' });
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
