import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';

import { EXAMPLES_ESLINT_OWNERSHIP_MARKER } from './constants/eslint.js';
import { createKnipConfig, createKnipMonorepoConfig } from './tools/knip/index.js';

describe('createKnipConfig', () => {
  it('keeps zero-config discovery while ignoring managed skill scripts', () => {
    expect(createKnipConfig()).toEqual({ ignoreFiles: ['.agents/skills/*/scripts/*.ts'] });
  });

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
      entry: ['scripts/release.ts'],
      project: ['scripts/**/*.ts'],
      ignore: ['fixtures/**'],
      ignoreBinaries: ['eslint', 'prettier'],
      ignoreDependencies: ['optional-package'],
      ignoreFiles: ['.agents/skills/*/scripts/*.ts', 'examples/package/prettier.config.cjs'],
    });
  });

  it('ignores only the Devtools-managed examples ESLint config', () => {
    const target = mkdtempSync(join(tmpdir(), 'devtools-knip-'));
    const originalDirectory = process.cwd();
    const examplesConfig = join(target, 'eslint.examples.config.mjs');
    try {
      writeFileSync(examplesConfig, 'export default [];\n');
      process.chdir(target);
      expect(createKnipConfig()).toEqual({ ignoreFiles: ['.agents/skills/*/scripts/*.ts'] });

      writeFileSync(examplesConfig, `${EXAMPLES_ESLINT_OWNERSHIP_MARKER}export default [];\n`);
      expect(createKnipConfig()).toEqual({
        ignoreFiles: ['.agents/skills/*/scripts/*.ts', 'eslint.examples.config.mjs'],
      });
      expect(createKnipConfig({ ignoreFiles: ['fixture.ts'] })).toEqual({
        ignoreFiles: ['.agents/skills/*/scripts/*.ts', 'fixture.ts', 'eslint.examples.config.mjs'],
      });
    } finally {
      process.chdir(originalDirectory);
      rmSync(target, { recursive: true, force: true });
    }
  });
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
      ignoreFiles: ['.agents/skills/*/scripts/*.ts', 'eslint.config.mjs'],
    });

    mkdirSync(join(target, 'examples', 'basic'), { recursive: true });
    writeFileSync(join(target, 'examples', 'basic', 'index.ts'), 'export {};\n');
    writeFileSync(join(target, 'eslint.examples.config.mjs'), 'export default [];\n');
    expect(createKnipConfig(optionalPaths)).toEqual({
      ...optionalPaths,
      ignoreFiles: ['.agents/skills/*/scripts/*.ts', ...optionalPaths.ignoreFiles],
    });
  } finally {
    process.chdir(originalDirectory);
    rmSync(target, { recursive: true, force: true });
  }
});

describe('createKnipMonorepoConfig', () => {
  it('keeps workspace topology defaults', () => {
    expect(createKnipMonorepoConfig()).toMatchObject({
      workspaces: {
        '.': {},
        'packages/*': {},
        'apps/*': {},
      },
    });
  });
});
