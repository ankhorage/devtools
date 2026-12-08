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
  expect(await Bun.file(join(target, 'paradox.config.json')).exists()).toBe(true);
  expect((await runRepositoryCommand(findCommand(['status']), [], context)).exitCode).toBe(0);
});

test('does not add bootstrap TypeScript configs to a repository with an authored root config', async () => {
  const target = await mkdtemp('/tmp/devtools-sparse-');
  paths.push(target);
  await mkdir(join(target, 'src'));
  await writeFile(join(target, 'src/index.ts'), 'export {}\n');
  await writeFile(join(target, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}\n');
  await writeFile(
    join(target, 'package.json'),
    '{"name":"fixture","type":"module","scripts":{"build":"tsc -p tsconfig.json"}}\n',
  );
  const output: string[] = [];
  const context = {
    cwd: target,
    syncDependencies: () =>
      Promise.resolve({ relativePath: 'bun.lock', action: 'created' as const }),
    writeStderr: (text: string) => output.push(text),
    writeStdout: (text: string) => output.push(text),
  };

  expect((await runRepositoryCommand(findCommand(['sync']), [], context)).exitCode).toBe(0);
  expect(await Bun.file(join(target, 'tsconfig.build.json')).exists()).toBe(false);
  expect((await runRepositoryCommand(findCommand(['status']), [], context)).exitCode).toBe(0);
});

test('preserves supported Paradox configuration and authored documentation during direct sync', async () => {
  const target = await mkdtemp('/tmp/devtools-sparse-');
  paths.push(target);
  await mkdir(join(target, 'docs'), { recursive: true });
  await mkdir(join(target, 'src'));
  await writeFile(join(target, 'src/index.ts'), 'export {};\n');
  await writeFile(
    join(target, 'paradox.config.ts'),
    "export default { output: { dir: 'docs' } };\n",
  );
  await writeFile(join(target, 'docs/authored.md'), '# Authored documentation\n');
  await writeFile(join(target, 'package.json'), '{"name":"fixture","type":"module"}\n');
  const output: string[] = [];
  const context = {
    cwd: target,
    syncDependencies: () =>
      Promise.resolve({ relativePath: 'bun.lock', action: 'created' as const }),
    writeStderr: (text: string) => output.push(text),
    writeStdout: (text: string) => output.push(text),
  };

  expect((await runRepositoryCommand(findCommand(['status']), [], context)).exitCode).toBe(1);
  expect(output.join('')).not.toContain('paradox.config.json missing');
  expect((await runRepositoryCommand(findCommand(['sync']), [], context)).exitCode).toBe(0);
  expect(await Bun.file(join(target, 'paradox.config.json')).exists()).toBe(false);
  expect(await readFile(join(target, 'paradox.config.ts'), 'utf8')).toBe(
    "export default { output: { dir: 'docs' } };\n",
  );
  expect(await readFile(join(target, 'docs/authored.md'), 'utf8')).toBe(
    '# Authored documentation\n',
  );
});

/*** Resolve one registered repository command for focused sparse-package coverage. */
function findCommand(path: readonly string[]) {
  const command = findDevtoolsCommandByPath(path);
  if (command?.kind !== 'repository')
    throw new Error(`Expected repository command: ${path.join(' ')}`);
  return command;
}
