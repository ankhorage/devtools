import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';

import { EXAMPLES_ESLINT_OWNERSHIP_MARKER } from './constants/eslint.js';
import { createKnipConfig, createKnipMonorepoConfig } from './tools/knip/index.js';

it('ignores managed skill scripts only when matching files exist', () => {
  const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
  const originalDirectory = process.cwd();
  const scriptsDirectory = join(target, '.agents', 'skills', 'example', 'scripts');
  try {
    process.chdir(target);
    expect(createKnipConfig()).toEqual({});
    expect(createKnipConfig({ ignoreFiles: ['.agents/skills/*/scripts/*.ts'] })).toEqual({
      ignoreFiles: ['.agents/skills/*/scripts/*.ts'],
    });

    mkdirSync(scriptsDirectory, { recursive: true });
    expect(createKnipConfig()).toEqual({});

    writeFileSync(join(scriptsDirectory, 'sync.ts'), 'export {};\n');
    expect(createKnipConfig()).toEqual({ ignoreFiles: ['.agents/skills/*/scripts/*.ts'] });
    expect(createKnipConfig({ ignoreFiles: ['.agents/skills/*/scripts/*.ts'] })).toEqual({
      ignoreFiles: ['.agents/skills/*/scripts/*.ts'],
    });
  } finally {
    process.chdir(originalDirectory);
    rmSync(target, { recursive: true, force: true });
  }
});

describe('createKnipConfig', () => {
  it('uses explicit repo-specific config when provided', () => {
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
      entry: ['scripts/release.ts', 'eslint.config.mjs'],
      project: ['scripts/**/*.ts'],
      ignore: ['fixtures/**'],
      ignoreBinaries: ['eslint', 'prettier'],
      ignoreDependencies: ['optional-package'],
      ignoreFiles: ['examples/package/prettier.config.cjs'],
    });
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

it('registers managed-tool files and a script-built canonical Worker as entrypoints', () => {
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
        'eslint.config.mjs',
        'eslint.local.config.mjs',
        'prettier.local.config.js',
        'src/worker/index.ts',
      ],
    });
  } finally {
    process.chdir(current);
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
        ignoreFiles: ['.agents/skills/*/scripts/*.ts'],
        workspaces: { '.': {}, 'packages/*': {}, 'apps/*': {} },
      });
    } finally {
      process.chdir(originalDirectory);
      rmSync(target, { recursive: true, force: true });
    }
  });
});
