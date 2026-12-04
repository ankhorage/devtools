import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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

const publicationArguments = [
  '--github-visibility',
  'public',
  '--publish-initial-git',
  '--reconcile-github',
  '--repository',
  'ankhorage/example',
] as const;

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
