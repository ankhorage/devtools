import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findDevtoolsCommandByPath } from './commands.js';
import { runRepositoryCommand } from './runRepositoryCommand.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

test('leaves dependency resolutions untouched when package sync skips dependencies', async () => {
  const target = await mkdtemp(join(tmpdir(), 'devtools-skip-dependencies-'));
  temporaryDirectories.push(target);
  await writeFile(join(target, 'package.json'), '{"name":"fixture","type":"module"}\n');
  const command = findDevtoolsCommandByPath(['package', 'sync']);
  if (command?.kind !== 'repository') throw new Error('Expected the package sync command.');
  const refreshed: string[] = [];
  const context = {
    cwd: target,
    syncDependencies: (directory: string) => {
      refreshed.push(directory);
      return Promise.resolve({ action: 'updated' as const, relativePath: 'bun.lock' });
    },
    writeStderr: () => undefined,
    writeStdout: () => undefined,
  };

  expect((await runRepositoryCommand(command, ['--skip-dependencies'], context)).exitCode).toBe(0);
  expect(refreshed).toEqual([]);
  expect((await runRepositoryCommand(command, [], context)).exitCode).toBe(0);
  expect(refreshed).toEqual([target]);
});
