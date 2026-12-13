import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, it } from 'bun:test';
import { ESLint } from 'eslint';

import type { DevtoolsEslintProfile } from './types.js';

import { createConfig } from './index.js';

type LintResult = Awaited<ReturnType<ESLint['lintFiles']>>[number];

interface LintWorkspace {
  readonly root: string;
  lint(code: string, fileName: string, fix?: boolean): Promise<LintResult>;
}

async function createLintWorkspace(
  profile: DevtoolsEslintProfile = 'base',
): Promise<LintWorkspace> {
  const root = await mkdtemp(path.join(tmpdir(), 'ankhorage-eslint-'));
  await writeFile(
    path.join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', strict: true },
      include: ['**/*.ts', '**/*.tsx'],
    }),
  );

  async function write(code: string, fileName: string): Promise<void> {
    const filePath = path.join(root, fileName);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, code);
  }

  async function lintFile(fileName: string, fix = false): Promise<LintResult> {
    const filePath = path.join(root, fileName);
    const eslint = new ESLint({
      cwd: root,
      fix,
      overrideConfig: createConfig({
        files: ['**/*.{ts,tsx}'],
        profile,
        project: ['./tsconfig.json'],
        tsconfigRootDir: root,
      }),
      overrideConfigFile: true,
    });
    const [result] = await eslint.lintFiles([filePath]);
    return result;
  }

  return {
    async lint(code, fileName, fix = false) {
      await write(code, fileName);
      return lintFile(fileName, fix);
    },
    root,
  };
}

function ruleIds(result: LintResult): string[] {
  expect(result.messages.filter((message) => message.fatal === true)).toEqual([]);
  return result.messages.flatMap((message) => (message.ruleId === null ? [] : [message.ruleId]));
}

it('executes import sorting through the composed shared config', async () => {
  const workspace = await createLintWorkspace();
  const source = "import { z } from 'z';\nimport { a } from 'a';\n\nvoid a;\nvoid z;\n";
  const result = await workspace.lint(source, 'imports.ts');
  expect(ruleIds(result)).toContain('perfectionist/sort-imports');

  const fixed = await workspace.lint(source, 'imports.ts', true);
  const output = fixed.output ?? '';
  expect(output.indexOf('from "a"')).toBeLessThan(output.indexOf('from "z"'));
});

it('preserves base import sorting in React profiles', async () => {
  const source = "import { z } from 'z';\nimport { a } from 'a';\n\nvoid a;\nvoid z;\n";
  for (const profile of ['next', 'react', 'react-native'] as const) {
    const workspace = await createLintWorkspace(profile);
    const result = await workspace.lint(source, `${profile}.ts`);
    expect(ruleIds(result)).toContain('perfectionist/sort-imports');
  }
});

it('executes profile-specific React and React Native rules', async () => {
  const react = await createLintWorkspace('react');
  const reactResult = await react.lint(
    "const html = '<b>x</b>';\nexport const view = <div dangerouslySetInnerHTML={{ __html: html }} />;\n",
    'react.tsx',
  );
  expect(ruleIds(reactResult)).toContain('react/no-danger');

  const native = await createLintWorkspace('react-native');
  const nativeResult = await native.lint(
    'export const view = <View style={{ flex: 1 }} />;\n',
    'native.tsx',
  );
  expect(ruleIds(nativeResult)).toContain('react-native/no-inline-styles');
});

it('executes Next.js Core Web Vitals rules without duplicate plugins', async () => {
  const workspace = await createLintWorkspace('next');
  const result = await workspace.lint(
    'export const view = <img src="/hero.png" alt="Hero" />;\n',
    'next.tsx',
  );
  expect(ruleIds(result)).toContain('@next/next/no-img-element');
});

it('keeps export sorting active', async () => {
  const workspace = await createLintWorkspace();
  const source = "export { z } from './z';\nexport { a } from './a';\n";
  const result = await workspace.lint(source, 'index.ts');
  expect(ruleIds(result)).toContain('perfectionist/sort-exports');
});

it('sorts source members without crossing explicit semantic boundaries', async () => {
  const workspace = await createLintWorkspace();
  const source = [
    "import './setup.js';",
    "import { z } from 'z';",
    "import { a } from 'a';",
    '',
    'declare const key: string;',
    '',
    'const value = { zebra: 1, alpha: 2 };',
    'const ordered = {',
    '  zebra: "first",',
    '  zebra: "override",',
    '',
    '  [key]: "computed",',
    '',
    '  alpha: "last",',
    '};',
    'type Shape = { zebra: string; alpha?: string; run(): void; optionalRun?(): void };',
    '',
    'void a;',
    'void ordered;',
    'void value;',
    'void z;',
    '',
  ].join('\n');
  const fixed = await workspace.lint(source, 'members.ts', true);
  const output = fixed.output ?? '';

  expect(output.indexOf('setup.js')).toBeLessThan(output.indexOf('from "a"'));
  expect(output.indexOf('from "a"')).toBeLessThan(output.indexOf('from "z"'));
  expect(output.indexOf('alpha: 2')).toBeLessThan(output.indexOf('zebra: 1'));
  expect(output.indexOf('zebra: string')).toBeLessThan(output.indexOf('alpha?: string'));
  expect(output.indexOf('run(): void')).toBeLessThan(output.indexOf('optionalRun?(): void'));
  expect(output.indexOf('zebra: "first"')).toBeLessThan(output.indexOf('zebra: "override"'));
  expect(output.indexOf('zebra: "override"')).toBeLessThan(output.indexOf('[key]: "computed"'));
  expect(output.indexOf('[key]: "computed"')).toBeLessThan(output.indexOf('alpha: "last"'));
});

it('does not reorder a property access that can execute a getter', async () => {
  const workspace = await createLintWorkspace();
  const source = [
    'const accessed: string[] = [];',
    'const source = {',
    '  get zebra() {',
    '    accessed.push("zebra");',
    '    return "zebra";',
    '  },',
    '};',
    '',
    'const value = { zebra: source.zebra, alpha: "alpha" };',
    '',
    'void accessed;',
    'void value;',
    '',
  ].join('\n');
  const result = await workspace.lint(source, 'side-effects.ts');
  const fixed = await workspace.lint(source, 'side-effects.ts', true);
  const output = fixed.output ?? source;

  expect(ruleIds(result)).not.toContain('perfectionist/sort-objects');
  expect(output.indexOf('zebra: source.zebra')).toBeLessThan(output.indexOf('alpha: "alpha"'));
});

it('sorts only known-safe JSON paths and supports JSONC tsconfig files', async () => {
  const workspace = await createLintWorkspace();
  const packageResult = await workspace.lint(
    [
      '{',
      '  "version": "1.0.0",',
      '  "name": "fixture",',
      '  "keywords": ["zebra", "alpha"],',
      '  "exports": { "./z": "./z.js", "./a": "./a.js" },',
      '  "scripts": { "zebra": "zebra", "alpha": "alpha" },',
      '  "dependencies": { "zebra": "1.0.0", "alpha": "1.0.0" }',
      '}',
    ].join('\n'),
    'package.json',
    true,
  );
  const packageOutput = packageResult.output ?? '';
  expect(packageOutput.indexOf('"name"')).toBeLessThan(packageOutput.indexOf('"version"'));
  expect(packageOutput.indexOf('"alpha"')).toBeLessThan(packageOutput.indexOf('"zebra"'));
  expect(packageOutput.indexOf('"./z"')).toBeLessThan(packageOutput.indexOf('"./a"'));

  const tsconfigResult = await workspace.lint(
    '{\n  // JSONC remains supported.\n  "compilerOptions": { "zebra": true, "alpha": true, "paths": { "zebra": ["zebra"], "alpha": ["alpha"] } }\n}\n',
    'tsconfig.json',
    true,
  );
  const tsconfigOutput = tsconfigResult.output ?? '';
  expect(tsconfigOutput.indexOf('"alpha": true')).toBeLessThan(
    tsconfigOutput.indexOf('"zebra": true'),
  );
  expect(tsconfigOutput.indexOf('"zebra": ["zebra"]')).toBeLessThan(
    tsconfigOutput.indexOf('"alpha": ["alpha"]'),
  );

  const generatedResult = await workspace.lint(
    '{"zebra":true,"alpha":true}',
    'paradox/output.json',
    true,
  );
  expect(generatedResult.output).toBeUndefined();

  const managedResult = await workspace.lint(
    '{"zebra":true,"alpha":true}',
    '.agents/skills/policy.json',
    true,
  );
  expect(managedResult.output).toBeUndefined();
});

it('leaves Devtools-managed TypeScript configs to their canonical renderer', async () => {
  const workspace = await createLintWorkspace();
  const result = await workspace.lint(
    '{"compilerOptions":{"zebra":true,"alpha":true}}',
    'tsconfig.native.json',
    true,
  );

  expect(result.output).toBeUndefined();
});

it('keeps the central TypeScript, unused-import, formatting, and restricted-import rules active', async () => {
  const workspace = await createLintWorkspace();
  const source = [
    "import 'react-native-reanimated-dnd';",
    "import { unused } from 'unused';",
    '',
    'const value:any=1;',
    'void value;',
    '',
  ].join('\n');
  const result = await workspace.lint(source, 'policy.ts');
  const rules = ruleIds(result);

  expect(rules).toContain('no-restricted-imports');
  expect(rules).toContain('unused-imports/no-unused-imports');
  expect(rules).toContain('@typescript-eslint/no-explicit-any');
  expect(rules).toContain('prettier/prettier');
});
