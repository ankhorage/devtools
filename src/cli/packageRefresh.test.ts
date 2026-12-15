import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { syncPackageManifest } from '../tools/package/index.js';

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

test('keeps a fresh package status current after a compatible Devtools patch refresh', async () => {
  const target = await mkdtemp('/tmp/devtools-package-refresh-');
  temporaryDirectories.push(target);
  await writeFile(join(target, 'package.json'), '{"name":"fixture","type":"module"}\n');
  await syncPackageManifest(target, await readDevtoolsVersionAsync(), { dryRun: false });
  const beforeRefresh = await readFile(join(target, 'package.json'), 'utf8');
  const sync = getRepositoryCommand(['package', 'sync']);
  const status = getRepositoryCommand(['package', 'status']);

  expect((await runRepositoryCommand(sync, [], createContext(target))).exitCode).toBe(0);
  expect(await readFile(join(target, 'package.json'), 'utf8')).toBe(beforeRefresh);
  expect((await runRepositoryCommand(status, [], createContext(target))).exitCode).toBe(0);
});

/*** Read the current package version so the fixture models a compatible patch refresh. */
async function readDevtoolsVersionAsync(): Promise<string> {
  const packageJson = JSON.parse(
    await readFile(new URL('../../package.json', import.meta.url), 'utf8'),
  ) as { readonly version?: unknown };
  if (typeof packageJson.version !== 'string')
    throw new Error('Expected a Devtools package version.');
  return packageJson.version;
}

/*** Resolve one repository command through the public command registry. */
function getRepositoryCommand(path: readonly string[]) {
  const command = findDevtoolsCommandByPath(path);
  if (command?.kind !== 'repository')
    throw new Error(`Expected repository command: ${path.join(' ')}`);
  return command;
}

/*** Build a fresh command context with an idempotent dependency-refresh boundary. */
function createContext(target: string) {
  return {
    cwd: target,
    syncDependencies: () =>
      Promise.resolve({ action: 'unchanged' as const, relativePath: 'bun.lock' }),
    writeStderr: () => undefined,
    writeStdout: () => undefined,
  };
}
