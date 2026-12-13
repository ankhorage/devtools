import { expect, test } from 'bun:test';

import { planBootstrapManifest } from './planBootstrapManifest.js';

const manifest = {
  bugs: { url: 'https://github.com/ankhorage/bootstrap-fixture/issues' },
  description: 'Fixture for bootstrap planning',
  homepage: 'https://github.com/ankhorage/bootstrap-fixture',
  keywords: ['fixture'],
  license: 'MIT',
  name: '@ankhorage/bootstrap-fixture',
  publishConfig: { access: 'public' },
  repository: { type: 'git', url: 'git+https://github.com/ankhorage/bootstrap-fixture.git' },
  version: '0.1.0',
};

test('plans compatible entrypoints and keeps authored scripts and dependency ranges', () => {
  const authored = {
    ...manifest,
    devDependencies: { typescript: '~6.0.3' },
    scripts: { test: 'bun test src' },
  };
  const toolchain = {
    '@ankhorage/paradox': '^0.7.0',
    '@types/node': '^26.6.11',
    typescript: '~6.0.2',
  };
  const result = planBootstrapManifest(authored, toolchain);
  expect(result.scripts).toMatchObject({
    build: 'tsc -p tsconfig.build.json',
    test: 'bun test src',
  });
  expect(result.devDependencies).toMatchObject({ typescript: authored.devDependencies.typescript });
  expect(result.exports).toEqual({
    '.': { default: './dist/index.js', types: './dist/index.d.ts' },
  });
  expect(planBootstrapManifest(result, toolchain)).toEqual(result);
});

test('reports missing authored fields and leaves private manifests unchanged', () => {
  expect(() => planBootstrapManifest({ publishConfig: manifest.publishConfig }, {})).toThrow(
    'Supply authored package.json fields',
  );
  const privatePackage = { ...manifest, private: true };
  expect(planBootstrapManifest(privatePackage, {})).toMatchObject({
    private: true,
    publishConfig: manifest.publishConfig,
  });
  expect(privatePackage).toEqual({ ...manifest, private: true });
});

test('keeps generated Expo applications runnable without package-only documentation commands', () => {
  const result = planBootstrapManifest(
    { main: 'expo-router/entry', private: true },
    { '@ankhorage/paradox': '^0.7.0', '@types/node': '^26.6.11', typescript: '~6.0.3' },
  );

  expect(result.scripts).toEqual({
    build: 'expo export --platform web',
    start: 'expo start',
    test: 'bun test --pass-with-no-tests',
    typecheck: 'tsc --noEmit -p tsconfig.json',
  });
  expect(result.devDependencies).toEqual({ '@types/node': '^26.6.11', typescript: '~6.0.3' });
});
