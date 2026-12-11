import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';

import { EXAMPLES_ESLINT_OWNERSHIP_MARKER } from './constants/eslint.js';
import { createKnipConfig, createKnipMonorepoConfig } from './tools/knip/index.js';
import { getKnipManagedFiles } from './tools/knip/managed.js';

it('ignores managed skill scripts only when matching files exist', () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  const originalDirectory = process.cwd();
  const scriptsDirectory = join(target, '.agents', 'skills', 'example', 'scripts');
  try {
    process.chdir(target);
    expect(createKnipConfig()).toEqual({});
    expect(createKnipConfig({ ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'] })).toEqual({
      ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'],
    });

    mkdirSync(scriptsDirectory, { recursive: true });
    expect(createKnipConfig()).toEqual({});

    writeFileSync(join(scriptsDirectory, 'sync.ts'), 'export {};\n');
    expect(createKnipConfig()).toEqual({ ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'] });
    expect(createKnipConfig({ ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'] })).toEqual({
      ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'],
    });
  } finally {
    process.chdir(originalDirectory);
    rmSync(target, { recursive: true, force: true });
  }
});

describe('createKnipConfig', () => {
  it('uses explicit repo-specific config when provided', () => {
    const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
    const originalDirectory = process.cwd();
    try {
      process.chdir(target);
      expect(
        createKnipConfig({
          entry: ['scripts/release.ts'],
          project: ['scripts/**/*.ts'],
          ignore: ['fixtures/**'],
          ignoreBinaries: ['eslint', 'prettier'],
          ignoreDependencies: ['optional-package'],
          ignoreFiles: ['examples/package/prettier.config.cjs'],
        }),
      ).toEqual({
        entry: ['scripts/release.ts'],
        project: ['scripts/**/*.ts'],
        ignore: ['fixtures/**'],
        ignoreBinaries: ['eslint', 'prettier'],
        ignoreDependencies: ['optional-package'],
        ignoreFiles: ['examples/package/prettier.config.cjs'],
      });
    } finally {
      process.chdir(originalDirectory);
      rmSync(target, { recursive: true, force: true });
    }
  });

  it('ignores only the Devtools-managed examples ESLint config', () => {
    const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
    const originalDirectory = process.cwd();
    const examplesConfig = join(target, 'eslint.examples.config.mjs');
    try {
      writeFileSync(examplesConfig, 'export default [];\n');
      process.chdir(target);
      expect(createKnipConfig()).toEqual({});

      writeFileSync(examplesConfig, `${EXAMPLES_ESLINT_OWNERSHIP_MARKER}export default [];\n`);
      expect(createKnipConfig()).toEqual({
        ignoreFiles: ['eslint.examples.config.mjs'],
      });
      expect(createKnipConfig({ ignoreFiles: ['fixture.ts'] })).toEqual({
        ignoreFiles: ['fixture.ts', 'eslint.examples.config.mjs'],
      });
    } finally {
      process.chdir(originalDirectory);
      rmSync(target, { recursive: true, force: true });
    }
  });
});

it('registers managed-tool and Worker entrypoints', () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  const current = process.cwd();

  try {
    mkdirSync(join(target, 'src/worker'), { recursive: true });
    for (const entry of [
      '.prettierrc.js',
      'eslint.config.mjs',
      'eslint.local.config.mjs',
      'prettier.local.config.js',
      'src/worker/index.ts',
    ]) {
      writeFileSync(join(target, entry), '');
    }
    writeFileSync(
      join(target, 'package.json'),
      JSON.stringify({
        scripts: { 'build:worker': 'bun build src/worker/index.ts --target browser' },
      }),
    );
    process.chdir(target);

    expect(createKnipConfig()).toEqual({
      entry: [
        '.prettierrc.js',
        'eslint.local.config.mjs',
        'prettier.local.config.js',
        'eslint.config.mjs',
        'src/worker/index.ts',
      ],
    });
  } finally {
    process.chdir(current);
    rmSync(target, { recursive: true, force: true });
  }
});

it('ignores nested managed skill scripts only when a TypeScript file exists in the tree', () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  const originalDirectory = process.cwd();
  const utilsDirectory = join(target, '.agents', 'skills', 'example', 'scripts', 'utils');
  try {
    process.chdir(target);
    mkdirSync(utilsDirectory, { recursive: true });
    writeFileSync(join(utilsDirectory, 'notes.md'), '');
    expect(createKnipConfig()).toEqual({});

    writeFileSync(join(utilsDirectory, 'isRecord.ts'), 'export {};\n');
    expect(createKnipConfig()).toEqual({ ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'] });
    expect(createKnipMonorepoConfig()).toMatchObject({
      ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'],
    });
  } finally {
    process.chdir(originalDirectory);
    rmSync(target, { recursive: true, force: true });
  }
});

it('registers the ESLint config only when present and not plugin-discovered, and does not ignore project files outside managed scripts', () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  const originalDirectory = process.cwd();
  try {
    process.chdir(target);
    mkdirSync(join(target, 'src'), { recursive: true });
    writeFileSync(join(target, 'src', 'unused.ts'), 'export {};\n');
    expect(createKnipConfig()).toEqual({});

    writeFileSync(join(target, 'eslint.config.mjs'), 'export default [];\n');
    expect(createKnipConfig()).toEqual({ entry: ['eslint.config.mjs'] });

    // Knip's ESLint plugin discovers the config itself once ESLint is declared.
    writeFileSync(
      join(target, 'package.json'),
      JSON.stringify({ devDependencies: { eslint: '^10.0.0' } }),
    );
    expect(createKnipConfig()).toEqual({});
  } finally {
    process.chdir(originalDirectory);
    rmSync(target, { recursive: true, force: true });
  }
});

it('omits missing optional starter paths and retains present paths', () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  const originalDirectory = process.cwd();
  const optionalPaths = {
    entry: ['src/index.ts', 'examples/*/index.ts'],
    ignoreFiles: ['eslint.examples.config.mjs', 'eslint.config.mjs'],
  };
  try {
    process.chdir(target);
    expect(createKnipConfig(optionalPaths)).toEqual({
      entry: ['src/index.ts'],
      ignoreFiles: ['eslint.config.mjs'],
    });

    mkdirSync(join(target, 'examples', 'basic'), { recursive: true });
    writeFileSync(join(target, 'examples', 'basic', 'index.ts'), 'export {};\n');
    writeFileSync(join(target, 'eslint.examples.config.mjs'), 'export default [];\n');
    expect(createKnipConfig(optionalPaths)).toEqual({
      ...optionalPaths,
      ignoreFiles: optionalPaths.ignoreFiles,
    });
  } finally {
    process.chdir(originalDirectory);
    rmSync(target, { recursive: true, force: true });
  }
});

it('uses the Expo-specific dependency boundary for a generated application bootstrap', async () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  try {
    mkdirSync(join(target, 'src/generated'), { recursive: true });
    writeFileSync(join(target, 'package.json'), JSON.stringify({ main: 'expo-router/entry' }));
    const [definition] = getKnipManagedFiles(true);
    if (definition.render === undefined)
      throw new Error('Expected the managed Knip config renderer.');

    expect(await definition.render(target))
      .toBe(`import { createKnipConfig } from '@ankhorage/devtools/knip';

export default createKnipConfig({ ignoreFiles: ['src/generated/**'] });
`);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

it('uses the Expo updates boundary when the application has no generated Runtime source', async () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  try {
    writeFileSync(join(target, 'package.json'), JSON.stringify({ main: 'expo-router/entry' }));
    const [definition] = getKnipManagedFiles(true);
    if (definition.render === undefined)
      throw new Error('Expected the managed Knip config renderer.');

    expect(await definition.render(target))
      .toBe(`import { createKnipConfig } from '@ankhorage/devtools/knip';

export default createKnipConfig({ ignoreDependencies: ['expo-updates'] });
`);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

it('ignores only Infra-owned provider packages selected by a generated Runtime application', async () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  try {
    mkdirSync(join(target, 'src/generated'), { recursive: true });
    writeFileSync(
      join(target, 'package.json'),
      JSON.stringify({
        dependencies: { '@ankhorage/infra-local': '^0.3.40' },
        main: 'expo-router/entry',
      }),
    );
    const [definition] = getKnipManagedFiles(true);
    if (definition.render === undefined)
      throw new Error('Expected the managed Knip config renderer.');

    expect(await definition.render(target))
      .toBe(`import { createKnipConfig } from '@ankhorage/devtools/knip';

export default createKnipConfig({ ignoreDependencies: [/^@ankhorage\\/infra-/], ignoreFiles: ['src/generated/**'] });
`);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

describe('createKnipMonorepoConfig', () => {
  it('keeps workspace topology defaults and shared managed skill-script exclusion', () => {
    const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
    const originalDirectory = process.cwd();
    const scriptsDirectory = join(target, '.agents', 'skills', 'example', 'scripts');
    try {
      process.chdir(target);
      expect(createKnipMonorepoConfig()).toEqual({
        workspaces: { '.': {}, 'packages/*': {}, 'apps/*': {} },
      });

      mkdirSync(scriptsDirectory, { recursive: true });
      writeFileSync(join(scriptsDirectory, 'sync.ts'), 'export {};\n');
      expect(createKnipMonorepoConfig()).toEqual({
        ignoreFiles: ['.agents/skills/*/scripts/**/*.ts'],
        workspaces: { '.': {}, 'packages/*': {}, 'apps/*': {} },
      });
    } finally {
      process.chdir(originalDirectory);
      rmSync(target, { recursive: true, force: true });
    }
  });
});
