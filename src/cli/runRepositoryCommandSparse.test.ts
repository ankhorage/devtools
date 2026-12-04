import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { findDevtoolsCommandByPath } from './commands.js';
import { runRepositoryCommand } from './runRepositoryCommand.js';
const paths: string[] = [];
afterEach(
  async () =>
    await Promise.all(
      paths.splice(0).map(async (path) => await rm(path, { force: true, recursive: true })),
    ),
);
test('direct sync completes sparse TypeScript packages without replacing authored scripts', async () => {
  const target = await mkdtemp('/tmp/devtools-sparse-');
  paths.push(target);
  await mkdir(join(target, 'src'));
  await writeFile(join(target, 'src/index.ts'), 'export {};\n');
  await writeFile(
    join(target, 'package.json'),
    '{"name":"fixture","type":"module","scripts":{"test":"bun test custom"}}\n',
  );
  const command = findDevtoolsCommandByPath(['sync']);
  if (command?.kind !== 'repository') throw new Error('Expected sync.');
  const output: string[] = [];
  const context = {
    cwd: target,
    syncDependencies: () =>
      Promise.resolve({ relativePath: 'bun.lock', action: 'created' as const }),
    writeStderr: (text: string) => output.push(text),
    writeStdout: (text: string) => output.push(text),
  };
  expect((await runRepositoryCommand(command, [], context)).exitCode).toBe(0);
  const manifest = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  expect(manifest.scripts.build).toBe('tsc -p tsconfig.build.json');
  expect(manifest.scripts.test).toBe('bun test custom');
  expect(await Bun.file(join(target, 'tsconfig.json')).exists()).toBe(true);
  expect(await Bun.file(join(target, 'tsconfig.build.json')).exists()).toBe(true);
});
