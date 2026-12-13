import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import {
  applyManagedPackageContract,
  inspectPackageManifest,
  isManagedPackageContractCurrent,
  syncPackageManifest,
} from './index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

test('merges standard scripts and the shared devtools dependency', () => {
  const updated = applyManagedPackageContract(
    {
      devDependencies: { eslint: '^10.0.0', typescript: '^5.9.3' },
      name: 'fixture',
      scripts: { test: 'bun test' },
    },
    '2.3.4',
  );

  expect(updated).toMatchObject({
    devDependencies: {
      '@ankhorage/devtools': '^2.3.4',
      '@types/bun': REPOSITORY_RULE_METADATA.runtime.bun.typesRange,
      typescript: '^5.9.3',
    },
    packageManager: REPOSITORY_RULE_METADATA.runtime.bun.packageManager,
    scripts: {
      'knip:check': 'ankhorage-knip',
      lint: 'ankhorage-eslint . --max-warnings=0',
      test: 'bun test',
    },
  });
  expect(readNestedValue(updated, 'devDependencies', 'eslint')).toBeUndefined();
  expect(readNestedValue(updated, 'scripts', 'knip')).toBeUndefined();
  expect(readNestedValue(updated, 'scripts', 'changeset')).toBeUndefined();
});

test('orders standalone TypeScript scripts after complete manifest synchronization', async () => {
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
        scripts: {
          test: 'custom test',
          'test:10': 'bun test ten',
          'test:2': 'bun test two',
        },
      },
      null,
      2,
    )}\n`,
  );

  expect(await syncPackageManifest(target, '2.3.4', { dryRun: false })).toMatchObject({
    action: 'updated',
  });

  const manifest = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  const scripts = readNestedRecord(manifest, 'scripts');
  expect(Object.keys(scripts)).toEqual([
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
  ]);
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
  expect(isManagedPackageContractCurrent(manifest, '2.3.4', true)).toBe(true);
  expect(await inspectPackageManifest(target, '2.3.4')).toMatchObject({ state: 'current' });
});

test('centralizes Changesets for repositories with config or release scripts', () => {
  const fixtures = [
    {
      changesetsConfigExists: true,
      manifest: {
        dependencies: { '@changesets/cli': '^2.30.0' },
        name: 'configured-fixture',
      },
    },
    {
      changesetsConfigExists: false,
      manifest: {
        devDependencies: { '@changesets/cli': '^2.31.0' },
        name: 'scripted-fixture',
        scripts: { 'version-packages': 'changeset version' },
      },
    },
  ] as const;

  for (const fixture of fixtures) {
    const updated = applyManagedPackageContract(
      fixture.manifest,
      '2.3.4',
      fixture.changesetsConfigExists,
    );

    expect(updated).toMatchObject({
      scripts: {
        changeset: 'ankhorage-changeset',
        'changeset:status': 'ankhorage-changeset status --since=origin/main',
        'version-packages': 'ankhorage-changeset version',
      },
    });
    expect(readNestedValue(updated, 'dependencies', '@changesets/cli')).toBeUndefined();
    expect(readNestedValue(updated, 'devDependencies', '@changesets/cli')).toBeUndefined();
    expect(isManagedPackageContractCurrent(updated, '2.3.4', true)).toBe(true);
  }
});

test('bootstraps release scripts for an explicitly public package', () => {
  const updated = applyManagedPackageContract(
    {
      name: 'fixture',
      publishConfig: { access: 'public' },
      scripts: { build: 'custom-build', 'check-types': 'tsc --noEmit' },
    },
    '2.3.4',
  );
  expect(updated).toMatchObject({
    scripts: {
      ...REPOSITORY_RULE_METADATA.changesets.packageScripts,
      build: 'custom-build',
      'check-types': 'tsc --noEmit',
      typecheck: 'bun run check-types',
    },
  });
  expect(readNestedValue(updated, 'devDependencies', '@changesets/cli')).toBeUndefined();
  expect(isManagedPackageContractCurrent(updated, '2.3.4')).toBe(true);
});

test('does not enroll an explicitly private application', () => {
  const updated = applyManagedPackageContract(
    { name: 'fixture', private: true, publishConfig: { access: 'public' } },
    '2.3.4',
  );
  expect(readNestedValue(updated, 'scripts', 'changeset')).toBeUndefined();
});

test('detects Changesets dependency and script drift', () => {
  const manifest = applyManagedPackageContract(
    { name: 'fixture', scripts: { changeset: 'changeset' } },
    '2.3.4',
  );

  expect(isManagedPackageContractCurrent(manifest, '2.3.4')).toBe(true);
  expect(
    isManagedPackageContractCurrent(
      {
        ...manifest,
        devDependencies: {
          ...readNestedRecord(manifest, 'devDependencies'),
          '@changesets/cli': '^2.31.1',
        },
      },
      '2.3.4',
    ),
  ).toBe(false);
  expect(
    isManagedPackageContractCurrent(
      {
        ...manifest,
        scripts: {
          ...readNestedRecord(manifest, 'scripts'),
          'changeset:status': 'changeset status --since=origin/main',
        },
      },
      '2.3.4',
    ),
  ).toBe(false);
});

test('removes the obsolete knip script that conflicts with the installed binary', () => {
  const updated = applyManagedPackageContract(
    {
      name: 'fixture',
      scripts: { knip: 'ankhorage-knip' },
    },
    '2.3.4',
  );

  expect(readNestedValue(updated, 'scripts', 'knip')).toBeUndefined();
  expect(readNestedValue(updated, 'scripts', 'knip:check')).toBe('ankhorage-knip');
  expect(isManagedPackageContractCurrent(updated, '2.3.4')).toBe(true);
});

test('moves devtools to devDependencies for ankh', () => {
  const updated = applyManagedPackageContract(
    {
      dependencies: {
        '@ankhorage/devtools': '^1.2.1',
        yaml: '^2.8.1',
      },
      devDependencies: {
        '@ankhorage/devtools': '^1.2.1',
        eslint: '^10.0.0',
        typescript: '^5.9.3',
      },
      name: '@ankhorage/ankh',
    },
    '2.3.4',
  );

  expect(updated).toMatchObject({
    dependencies: {
      yaml: '^2.8.1',
    },
    devDependencies: {
      '@ankhorage/devtools': '^2.3.4',
      '@types/bun': REPOSITORY_RULE_METADATA.runtime.bun.typesRange,
      typescript: '^5.9.3',
    },
    packageManager: REPOSITORY_RULE_METADATA.runtime.bun.packageManager,
  });
  expect(readNestedValue(updated, 'dependencies', '@ankhorage/devtools')).toBeUndefined();
  expect(readNestedValue(updated, 'devDependencies', 'eslint')).toBeUndefined();
  expect(isManagedPackageContractCurrent(updated, '2.3.4')).toBe(true);
});

test('detects runtime devtools placement as drift for ankh', () => {
  const manifest = applyManagedPackageContract({ name: '@ankhorage/ankh' }, '2.3.4');
  const misplaced = {
    ...manifest,
    dependencies: {
      '@ankhorage/devtools': '^2.3.4',
    },
    devDependencies: {
      ...readNestedRecord(manifest, 'devDependencies'),
      '@ankhorage/devtools': undefined,
    },
  };

  expect(isManagedPackageContractCurrent(misplaced, '2.3.4')).toBe(false);
});

test('detects managed package drift without caring about unrelated fields', () => {
  const manifest = applyManagedPackageContract({ name: 'fixture', private: true }, '2.3.4');
  expect(isManagedPackageContractCurrent(manifest, '2.3.4')).toBe(true);
  expect(isManagedPackageContractCurrent({ ...manifest, private: false }, '2.3.4')).toBe(true);
  expect(isManagedPackageContractCurrent(manifest, '2.3.5')).toBe(true);
  expect(isManagedPackageContractCurrent(manifest, '3.0.0')).toBe(false);
  expect(
    isManagedPackageContractCurrent({ ...manifest, packageManager: 'bun@0.0.0' }, '2.3.4'),
  ).toBe(false);
  expect(
    isManagedPackageContractCurrent(
      {
        ...manifest,
        devDependencies: {
          ...readNestedRecord(manifest, 'devDependencies'),
          '@types/bun': '^0.0.0',
        },
      },
      '2.3.4',
    ),
  ).toBe(false);
});

test('applies only the Bun policy to devtools itself', () => {
  const manifest = {
    dependencies: { eslint: '^10.2.0' },
    name: '@ankhorage/devtools',
    scripts: { lint: 'eslint .' },
  };
  const updated = applyManagedPackageContract(manifest, '2.3.4');

  expect(updated).toMatchObject({
    dependencies: { eslint: '^10.2.0' },
    devDependencies: { '@types/bun': REPOSITORY_RULE_METADATA.runtime.bun.typesRange },
    name: '@ankhorage/devtools',
    packageManager: REPOSITORY_RULE_METADATA.runtime.bun.packageManager,
    scripts: { lint: 'eslint .' },
  });
  expect(isManagedPackageContractCurrent(updated, '2.3.4')).toBe(true);
});

function readNestedValue(
  object: Record<string, unknown>,
  property: string,
  nestedProperty: string,
): unknown {
  const nested = new Map(Object.entries(object)).get(property);
  return isRecord(nested) ? new Map(Object.entries(nested)).get(nestedProperty) : undefined;
}

function readNestedRecord(
  object: Record<string, unknown>,
  property: string,
): Record<string, unknown> {
  const nested = new Map(Object.entries(object)).get(property);
  return isRecord(nested) ? nested : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
