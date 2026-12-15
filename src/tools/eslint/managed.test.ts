import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { format } from 'prettier';

import {
  inspectManagedFiles,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';

import { eslintManagedFiles } from './managed.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

test('synchronizes the examples config only while a root TypeScript example exists', async () => {
  const target = await mkdtemp('/tmp/devtools-eslint-managed-');
  temporaryDirectories.push(target);

  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  expect(await Bun.file(join(target, 'eslint.examples.config.mjs')).exists()).toBe(false);

  await mkdir(join(target, 'examples'));
  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  expect(await Bun.file(join(target, 'eslint.examples.config.mjs')).exists()).toBe(false);

  await writeFile(join(target, 'examples', 'example.ts'), 'export {};\n');
  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  const examplesConfig = await readFile(join(target, 'eslint.examples.config.mjs'), 'utf8');
  await writeFile(join(target, 'eslint.examples.config.mjs'), `${examplesConfig}\n// stale\n`);
  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  expect(await readFile(join(target, 'eslint.examples.config.mjs'), 'utf8')).toBe(examplesConfig);

  await rm(join(target, 'examples'), { recursive: true });
  expect(await syncManagedFiles(target, eslintManagedFiles, { dryRun: true })).toContainEqual({
    action: 'would-remove',
    relativePath: 'eslint.examples.config.mjs',
  });
  expect(await Bun.file(join(target, 'eslint.examples.config.mjs')).exists()).toBe(true);

  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  expect(await Bun.file(join(target, 'eslint.examples.config.mjs')).exists()).toBe(false);
});

test('includes Next.js application TypeScript and JavaScript source roots in the managed scope', async () => {
  const target = await mkdtemp('/tmp/devtools-eslint-managed-');
  temporaryDirectories.push(target);
  await writeFile(
    join(target, 'package.json'),
    JSON.stringify({ dependencies: { next: '16.4.6' } }),
  );

  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });

  const config = await readFile(join(target, 'eslint.config.mjs'), 'utf8');
  for (const directory of ['app', 'components', 'lib', 'worker', 'scripts', 'tests']) {
    expect(config).toContain(`'${directory}/**/*.{ts,tsx}'`);
    expect(config).toContain(`'${directory}/**/*.{js,mjs,cjs}'`);
  }
  expect(await syncManagedFiles(target, eslintManagedFiles, { dryRun: false })).toContainEqual({
    action: 'unchanged',
    relativePath: 'eslint.config.mjs',
  });
});

test('keeps Expo application source in scope while excluding owner-generated runtime files', async () => {
  const target = await mkdtemp('/tmp/devtools-eslint-managed-');
  temporaryDirectories.push(target);
  await writeFile(join(target, 'package.json'), JSON.stringify({ main: 'expo-router/entry' }));

  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });

  const config = await readFile(join(target, 'eslint.config.mjs'), 'utf8');
  expect(config).toContain("'app/**/*.{ts,tsx}'");
  expect(config).toContain("additionalIgnores: ['src/generated/**']");
});

test('renders a Prettier-stable managed ESLint config', async () => {
  const target = await mkdtemp('/tmp/devtools-eslint-managed-');
  temporaryDirectories.push(target);

  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  expect(
    await format(await readFile(join(target, 'eslint.config.mjs'), 'utf8'), {
      arrowParens: 'always',
      filepath: 'eslint.config.mjs',
      printWidth: 100,
      semi: true,
      singleQuote: true,
      tabWidth: 2,
      trailingComma: 'all',
    }),
  ).toBe(await readFile(join(target, 'eslint.config.mjs'), 'utf8'));

  await writeFile(
    join(target, 'package.json'),
    JSON.stringify({ dependencies: { next: '16.4.6' } }),
  );
  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });

  const config = await readFile(join(target, 'eslint.config.mjs'), 'utf8');
  expect(
    await format(config, {
      arrowParens: 'always',
      filepath: 'eslint.config.mjs',
      printWidth: 100,
      semi: true,
      singleQuote: true,
      tabWidth: 2,
      trailingComma: 'all',
    }),
  ).toBe(config);
  expect(await syncManagedFiles(target, eslintManagedFiles, { dryRun: false })).toContainEqual({
    action: 'unchanged',
    relativePath: 'eslint.config.mjs',
  });
});

test('renders a Prettier-stable managed examples ESLint config', async () => {
  const target = await mkdtemp('/tmp/devtools-eslint-managed-');
  temporaryDirectories.push(target);
  await mkdir(join(target, 'examples'));
  await writeFile(join(target, 'examples', 'example.ts'), 'export {};\n');

  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });

  const config = await readFile(join(target, 'eslint.examples.config.mjs'), 'utf8');
  expect(
    await format(config, {
      arrowParens: 'avoid',
      filepath: 'eslint.examples.config.mjs',
      printWidth: 80,
      semi: true,
      singleQuote: true,
      tabWidth: 2,
      trailingComma: 'all',
    }),
  ).toBe(config);
});

test('ignores dependency, generated, and declaration files when detecting TypeScript examples', async () => {
  const target = await mkdtemp('/tmp/devtools-eslint-managed-');
  temporaryDirectories.push(target);

  await mkdir(join(target, 'examples/basic-usage/node_modules/dependency'), { recursive: true });
  await mkdir(join(target, 'examples/basic-usage/dist'), { recursive: true });
  await writeFile(
    join(target, 'examples/basic-usage/node_modules/dependency/index.ts'),
    'export const dependency = true;\n',
  );
  await writeFile(join(target, 'examples/basic-usage/types.d.ts'), 'export interface Example {}\n');
  await writeFile(
    join(target, 'examples/basic-usage/dist/generated.ts'),
    'export const generated = true;\n',
  );
  await writeFile(join(target, 'examples/basic-usage/example.json'), '{}\n');

  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  expect(await Bun.file(join(target, 'eslint.examples.config.mjs')).exists()).toBe(false);

  await writeFile(join(target, 'examples/basic-usage/main.tsx'), 'export {};\n');
  await syncManagedFiles(target, eslintManagedFiles, { dryRun: false });
  expect(await Bun.file(join(target, 'eslint.examples.config.mjs')).exists()).toBe(true);
});

test('protects a consumer config without an examples directory or a local override file', async () => {
  const target = await mkdtemp('/tmp/devtools-eslint-managed-');
  temporaryDirectories.push(target);
  const configPath = join(target, 'eslint.examples.config.mjs');
  const original = 'export default [{ rules: { semi: "error" } }];\n';
  await writeFile(configPath, original);
  const statusError = await inspectManagedFiles(target, eslintManagedFiles).catch(
    (error: unknown) => error,
  );
  expect(statusError instanceof Error && statusError.message).toContain('consumer-owned');
  const syncError = await syncManagedFiles(target, eslintManagedFiles, { dryRun: false }).catch(
    (error: unknown) => error,
  );
  expect(syncError instanceof Error && syncError.message).toContain('consumer-owned');
  expect(await readFile(configPath, 'utf8')).toBe(original);
  expect(await Bun.file(join(target, 'eslint.local.config.mjs')).exists()).toBe(false);
});
