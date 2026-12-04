import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { init } from './init.js';

const temporaryDirectories: string[] = [];

test('never publishes when metadata or Sync validation fails', async () => {
  const target = await createTargetAsync();
  let publications = 0;
  const context = { cwd: target, writeStderr: () => undefined, writeStdout: () => undefined };

  for (const exitCode of [1, 0]) {
    publications = 0;
    const result = await init([], context, {
      publishBootstrapRepositoryAsync: () => {
        publications += 1;
        return Promise.resolve();
      },
      runRepositoryCommand: () => Promise.resolve({ exitCode }),
      runRepositoryMetadataCommandAsync: () =>
        Promise.resolve({ exitCode: exitCode === 1 ? 0 : 1 }),
    });

    expect(result).toEqual({ exitCode: 1 });
    expect(publications).toBe(0);
  }
});

async function createTargetAsync(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-bootstrap-init-');
  temporaryDirectories.push(target);
  await mkdir(join(target, 'src'), { recursive: true });
  await writeFile(join(target, 'src/index.ts'), 'export {};\n');
  await writeFile(
    join(target, 'package.json'),
    JSON.stringify({ name: 'fixture', private: true, version: '0.1.0' }),
  );
  return target;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(async (path) => rm(path, { recursive: true })),
  );
});
