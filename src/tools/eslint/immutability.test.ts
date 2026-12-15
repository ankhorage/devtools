import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { ESLint } from 'eslint';

import { createConfig } from './index.js';

type LintResult = Awaited<ReturnType<ESLint['lintFiles']>>[number];
interface ImmutabilityPolicy {
  readonly files?: string[];
}

async function lintImmutabilityFile(
  code: string,
  fileName: string,
  immutability?: ImmutabilityPolicy,
): Promise<LintResult> {
  const root = await mkdtemp(path.join(tmpdir(), 'ankhorage-eslint-immutability-'));
  const filePath = path.join(root, fileName);
  await writeFile(
    path.join(root, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true }, include: ['**/*.ts', '**/*.tsx'] }),
  );
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, code);
  const eslint = new ESLint({
    cwd: root,
    overrideConfig: createConfig({
      files: ['**/*.{ts,tsx}'],
      ...(immutability === undefined ? {} : { immutability }),
      javascriptFiles: ['**/*.{js,jsx}'],
      profile: 'base',
      project: ['./tsconfig.json'],
      tsconfigRootDir: root,
    }),
    overrideConfigFile: true,
  });
  const [result] = await eslint.lintFiles([filePath]);
  return result;
}

function ruleIds(result: LintResult): string[] {
  expect(result.messages.filter((message) => message.fatal === true)).toEqual([]);
  return result.messages.flatMap((message) => (message.ruleId === null ? [] : [message.ruleId]));
}

it('keeps immutability enforcement out of default TypeScript and JavaScript profiles', async () => {
  const source =
    'let values = [1];\nvalues.push(2);\nvalues = [...values, 3];\nexport { values };\n';
  const typescript = await lintImmutabilityFile(source, 'default.ts');
  const javascript = await lintImmutabilityFile(source, 'default.js');

  expect(ruleIds(typescript)).not.toContain('functional/immutable-data');
  expect(ruleIds(typescript)).not.toContain('functional/no-let');
  expect(ruleIds(javascript)).not.toContain('functional/immutable-data');
  expect(ruleIds(javascript)).not.toContain('functional/no-let');
});

it('reports mutation and reassignment while accepting immutable TypeScript updates', async () => {
  const mutable = await lintImmutabilityFile(
    'let values = { count: 1 };\nvalues.count = 2;\nvalues = { ...values, count: 3 };\nexport { values };\n',
    'immutable.ts',
    {},
  );
  const immutable = await lintImmutabilityFile(
    'const values = { count: 1 };\nexport const updated = { ...values, count: 2 };\n',
    'immutable-update.ts',
    {},
  );

  expect(ruleIds(mutable)).toContain('functional/immutable-data');
  expect(ruleIds(mutable)).toContain('functional/no-let');
  expect(ruleIds(immutable)).not.toContain('functional/immutable-data');
  expect(ruleIds(immutable)).not.toContain('functional/no-let');
});

it('reports JavaScript mutation, reassignment, and direct property deletion', async () => {
  const mutable = await lintImmutabilityFile(
    'let values = { first: 1 };\ndelete values.first;\nvalues.first = 2;\nvalues = { ...values, first: 3 };\nexport { values };\n',
    'immutable.js',
    {},
  );
  const immutable = await lintImmutabilityFile(
    'const values = [1];\nexport const updated = [...values, 2];\n',
    'immutable-update.js',
    {},
  );

  expect(ruleIds(mutable)).toContain('no-restricted-syntax');
  expect(ruleIds(mutable)).toContain('functional/no-let');
  expect(ruleIds(immutable)).not.toContain('no-restricted-syntax');
  expect(ruleIds(immutable)).not.toContain('functional/no-let');
});

it('restricts the opt-in policy to configured TypeScript and JavaScript source globs', async () => {
  const source = 'let values = [1];\nvalues.push(2);\nexport { values };\n';
  const unsupportedJavaScript = await lintImmutabilityFile(source, 'src/policy/value.mjs', {
    files: ['src/policy/**'],
  });

  expect(ruleIds(unsupportedJavaScript)).not.toContain('functional/immutable-data');
  expect(ruleIds(unsupportedJavaScript)).not.toContain('functional/no-let');
  expect(ruleIds(unsupportedJavaScript)).not.toContain('no-restricted-syntax');
});

it('limits the opt-in policy to explicitly selected mutation-free boundaries', async () => {
  const source = 'let values = [1];\nvalues.push(2);\nexport { values };\n';
  const policy = await lintImmutabilityFile(source, 'src/policy/value.ts', {
    files: ['src/policy/**/*.{ts,tsx,js,jsx}'],
  });
  const adapter = await lintImmutabilityFile(source, 'src/adapters/value.ts', {
    files: ['src/policy/**/*.{ts,tsx,js,jsx}'],
  });

  expect(ruleIds(policy)).toContain('functional/immutable-data');
  expect(ruleIds(policy)).toContain('functional/no-let');
  expect(ruleIds(adapter)).not.toContain('functional/immutable-data');
  expect(ruleIds(adapter)).not.toContain('functional/no-let');
});
