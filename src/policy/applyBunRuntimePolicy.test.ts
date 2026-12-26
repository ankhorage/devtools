import { expect, test } from 'bun:test';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import { applyBunRuntimePolicy } from './applyBunRuntimePolicy.js';

test('keeps Bun settings in canonical order when the usual insertion anchors are absent', () => {
  const result = applyBunRuntimePolicy({
    name: '@ankhorage/devtools',
    publishConfig: {},
    devDependencies: Object.fromEntries([
      ['@types/node', '1.0.0'],
      ['@types/bun', '0.0.0'],
    ]),
    packageManager: 'bun@0.0.0',
  });

  expect(Object.keys(result)).toEqual([
    'name',
    'packageManager',
    'publishConfig',
    'devDependencies',
  ]);
  expect(Object.keys(result.devDependencies as object)).toEqual(['@types/bun', '@types/node']);
  expect(result.packageManager).toBe(REPOSITORY_RULE_METADATA.runtime.bun.packageManager);
  expect(result.devDependencies).toEqual({
    '@types/bun': REPOSITORY_RULE_METADATA.runtime.bun.typesRange,
    '@types/node': '1.0.0',
  });
});

test('naturally sorts Bun types with managed and authored development dependencies', () => {
  const manifest = {
    devDependencies: {
      '@types/culori': '^4.0.0',
      '@types/node': '^25.0.0',
      typescript: '^5.9.0',
      'zod-2': '^1.0.0',
      'zod-10': '^1.0.0',
    },
  };

  const result = applyBunRuntimePolicy(manifest);

  expect(Object.keys(result.devDependencies as object)).toEqual([
    '@types/bun',
    '@types/culori',
    '@types/node',
    'typescript',
    'zod-2',
    'zod-10',
  ]);
  expect(result.devDependencies).toEqual({
    '@types/bun': REPOSITORY_RULE_METADATA.runtime.bun.typesRange,
    '@types/culori': '^4.0.0',
    '@types/node': '^25.0.0',
    typescript: '^5.9.0',
    'zod-2': '^1.0.0',
    'zod-10': '^1.0.0',
  });
  expect(applyBunRuntimePolicy(result)).toEqual(result);
});
