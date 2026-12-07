import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { init } from './init.js';

const temporaryDirectories: string[] = [];
const operations = {
  publishBootstrapRepositoryAsync: () => Promise.resolve(),
  runBootstrapScriptsAsync: () => Promise.resolve(),
  runRepositoryCommand: () => Promise.resolve({ exitCode: 0 }),
  runRepositoryMetadataCommandAsync: () => Promise.resolve({ exitCode: 0 }),
};

test('keeps the configured ZORA AppManifest aligned with persisted infrastructure', async () => {
  const target = await createTargetAsync('zora-infrastructure');
  const infrastructure = {
    deployment: { compute: { provider: 'local' }, runtime: { provider: 'minikube' } },
  };

  const result = await init(
    [
      ...applicationArguments('@example/application', 'example/application'),
      '--infrastructure-config',
      JSON.stringify(infrastructure),
    ],
    createContext(target),
    operations,
  );

  expect(result).toEqual({ exitCode: 0 });
  expect(await Bun.file(join(target, 'src', 'app', 'index.tsx')).exists()).toBe(true);
  expect(await Bun.file(join(target, 'src', 'index.ts')).exists()).toBe(false);
  expect(JSON.parse(await readFile(join(target, 'ankh.infra.json'), 'utf8')) as unknown).toEqual({
    environments: { local: infrastructure },
    modules: {},
  });
  expect(await readFile(join(target, 'src', 'ankh.manifest.ts'), 'utf8')).toContain(
    '"infra":{"environments":{"local":{"deployment":{"compute":{"provider":"local"},"runtime":{"provider":"minikube"}}}},"modules":{}}',
  );
});

test('materializes the released plain Expo application without ZORA', async () => {
  const target = await createTargetAsync('plain-expo');
  const result = await init(
    [
      ...applicationArguments('@example/plain-application', 'example/plain-application'),
      '--ui-framework',
      'none',
    ],
    createContext(target),
    operations,
  );

  expect(result).toEqual({ exitCode: 0 });
  expect(await Bun.file(join(target, 'app', 'index.tsx')).exists()).toBe(true);
  const manifest = await readFile(join(target, 'package.json'), 'utf8');
  expect(manifest).toContain('"expo"');
  expect(manifest).toContain('"name": "@example/plain-application"');
});

test('plans a configured application dry run without materializing files', async () => {
  const target = await createTargetAsync('dry-run');
  const result = await init(
    [
      ...applicationArguments('@example/dry-run', 'example/dry-run'),
      '--dry-run',
      '--infrastructure-config',
      JSON.stringify({
        deployment: { compute: { provider: 'local' }, runtime: { provider: 'minikube' } },
      }),
    ],
    createContext(target),
    operations,
  );

  expect(result).toEqual({ exitCode: 0 });
  expect(await Bun.file(join(target, 'package.json')).exists()).toBe(false);
  expect(await Bun.file(join(target, 'ankh.infra.json')).exists()).toBe(false);
  expect(await Bun.file(join(target, 'src', 'app', 'index.tsx')).exists()).toBe(false);
});

/*** Provide the complete non-interactive bootstrap identity for one application starter. */
function applicationArguments(name: string, repository: string): readonly string[] {
  return [
    '--copyright-owner',
    'Example Owner',
    '--description',
    'A generated application',
    '--keywords',
    'example',
    '--kind',
    'application',
    '--license',
    'MIT',
    '--name',
    name,
    '--purpose',
    'Exercise released application materialization.',
    '--release-profile',
    'none',
    '--repository',
    repository,
    '--summary',
    'Application bootstrap coverage.',
    '--title',
    'Application',
  ];
}

/*** Create one empty application target that the bootstrap command owns. */
async function createTargetAsync(name: string): Promise<string> {
  const target = await mkdtemp(`/tmp/devtools-bootstrap-${name}-`);
  temporaryDirectories.push(target);
  return target;
}

/*** Keep generated application tests independent from terminal output. */
function createContext(cwd: string) {
  return { cwd, writeStderr: () => undefined, writeStdout: () => undefined };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(async (path) => rm(path, { recursive: true })),
  );
});
