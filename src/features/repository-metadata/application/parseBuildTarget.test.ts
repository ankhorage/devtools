import { expect, test } from 'bun:test';

import { parseBuildTarget } from './parseBuildTarget.js';

const target = {
  language: 'typescript',
  framework: 'react',
  platforms: ['web'],
  entry: './web',
  outDir: 'web-dist',
  compilation: 'source' as const,
};

test('preserves a sourceCompiler that declares only config', () => {
  expect(
    parseBuildTarget({ ...target, sourceCompiler: { config: 'tsconfig.source.json' } }),
  ).toEqual({ ...target, sourceCompiler: { config: 'tsconfig.source.json' } });
});

test('rejects unsupported sourceCompiler members', () => {
  expect(
    parseBuildTarget({
      ...target,
      sourceCompiler: { config: 'tsconfig.source.json', extra: true },
    }),
  ).toBeUndefined();
});

test('rejects a sourceCompiler without a config', () => {
  expect(parseBuildTarget({ ...target, sourceCompiler: {} })).toBeUndefined();
});
