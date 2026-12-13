import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { resolveBuildTargetManagedFilesAsync } from './resolveBuildTargetManagedFilesAsync.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

const nativeTarget = {
  builder: { script: 'build' },
  entry: '.',
  framework: 'react-native',
  language: 'typescript',
  outDir: 'dist',
  platforms: ['ios', 'android', 'web'],
  sources: { entries: ['src/index.ts'] },
};

const webTarget = {
  builder: { script: 'build:web-components' },
  entry: './web',
  framework: 'react',
  language: 'typescript',
  outDir: 'web-dist',
  platforms: ['web'],
  sources: { entries: ['src/web.ts'] },
};

test('keeps emit configs unchanged when compilation is omitted or emit', async () => {
  const omitted = await resolveBuildTargetManagedFilesAsync(
    await createTargetAsync({ native: nativeTarget, web: webTarget }),
  );
  const explicit = await resolveBuildTargetManagedFilesAsync(
    await createTargetAsync({
      native: { ...nativeTarget, compilation: 'emit' },
      web: { ...webTarget, compilation: 'emit' },
    }),
  );

  const render = (definitions: typeof omitted) =>
    definitions.map(({ contents, relativePath }) => ({ contents, relativePath }));
  expect(render(explicit)).toEqual(render(omitted));
  for (const definition of omitted.filter((entry) => entry.relativePath !== 'tsconfig.base.json')) {
    expect(definition.contents).not.toContain('noEmit');
    expect(definition.contents).not.toContain('moduleResolution');
    expect(definition.contents).not.toContain('.test.ts');
  }
});

test('generates non-emitting bundler source configs for source compilation', async () => {
  const target = await createTargetAsync({
    native: { ...nativeTarget, compilation: 'source' },
    web: { ...webTarget, compilation: 'source' },
  });
  const definitions = await resolveBuildTargetManagedFilesAsync(target);
  const contentsOf = (path: string) =>
    definitions.find((definition) => definition.relativePath === path)?.contents ?? '';

  for (const path of ['tsconfig.native.json', 'tsconfig.web.json']) {
    expect(contentsOf(path)).toContain('"module": "ESNext"');
    expect(contentsOf(path)).toContain('"moduleResolution": "Bundler"');
    expect(contentsOf(path)).toContain('"noEmit": true');
    expect(contentsOf(path)).toContain('"**/*.test.ts"');
    expect(contentsOf(path)).toContain('"**/*.test.tsx"');
  }
  expect(contentsOf('tsconfig.base.json')).toContain('"module": "NodeNext"');
  expect(contentsOf('tsconfig.base.json')).toContain('"moduleResolution": "NodeNext"');
});

test('rejects source compilation without a declared builder', async () => {
  const { builder: _builder, ...nativeWithoutBuilder } = nativeTarget;
  const target = await createTargetAsync({
    native: { ...nativeWithoutBuilder, compilation: 'source' },
  });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'Build target . requires a builder for source compilation.',
  );
});

test('rejects unsupported compilation values as invalid metadata', async () => {
  const target = await createTargetAsync({ native: { ...nativeTarget, compilation: 'watch' } });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'Invalid repository metadata at src/metadata/repository.json.',
  );
});

test('references the repository-owned source compiler config after the strict base', async () => {
  const target = await createTargetAsync({
    web: {
      ...webTarget,
      compilation: 'source',
      sourceCompiler: { config: 'tsconfig.source.json' },
    },
  });
  await writeFile(join(target, 'tsconfig.source.json'), '{}\n');
  const definitions = await resolveBuildTargetManagedFilesAsync(target);
  const web =
    definitions.find((definition) => definition.relativePath === 'tsconfig.web.json')?.contents ??
    '';

  expect(web).toContain('"./tsconfig.base.json"');
  expect(web).toContain('"./tsconfig.source.json"');
  expect(web.indexOf('tsconfig.base.json')).toBeLessThan(web.indexOf('tsconfig.source.json'));
  const base = definitions.find((definition) => definition.relativePath === 'tsconfig.base.json');
  expect(base?.contents).toContain('"skipLibCheck": false');
  expect(base?.contents).toContain('"moduleResolution": "NodeNext"');
});

test('rejects a source compiler without source compilation', async () => {
  const target = await createTargetAsync({
    web: { ...webTarget, sourceCompiler: { config: 'tsconfig.source.json' } },
  });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'declares a source compiler but does not use source compilation',
  );
});

test('rejects missing, managed, or malformed source compiler configs', async () => {
  const source = { ...webTarget, compilation: 'source' };
  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(
      await createTargetAsync({ web: { ...source, sourceCompiler: { config: 'missing.json' } } }),
    ),
    'missing source compiler config: missing.json',
  );
  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(
      await createTargetAsync({
        web: { ...source, sourceCompiler: { config: 'tsconfig.web.json' } },
      }),
    ),
    'invalid source compiler config: tsconfig.web.json',
  );
  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(
      await createTargetAsync({ web: { ...source, sourceCompiler: { config: 3 } } }),
    ),
    'Invalid repository metadata at src/metadata/repository.json.',
  );
});

/*** Assert that a promise fails with an expected user-facing message. */
async function expectFailureAsync(operation: Promise<unknown>, message: string): Promise<void> {
  try {
    await operation;
  } catch (error) {
    expect(error).toHaveProperty('message', expect.stringContaining(message));
    return;
  }
  throw new Error(`Expected operation to fail with: ${message}`);
}

/*** Create a repository fixture declaring the given build targets and their builder scripts. */
async function createTargetAsync(targets: Record<string, unknown>): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-build-compilation-');
  temporaryDirectories.push(target);
  await mkdir(join(target, 'src/metadata'), { recursive: true });
  await writeFile(join(target, 'src/index.ts'), 'export {};\n');
  await writeFile(join(target, 'src/web.ts'), 'export {};\n');
  await writeFile(
    join(target, 'package.json'),
    JSON.stringify({
      exports: {
        '.': { import: './dist/index.js', types: './dist/index.d.ts' },
        './web': { import: './web-dist/index.js', types: './web-dist/index.d.ts' },
      },
      scripts: { build: 'bun build.ts', 'build:web-components': 'bun build-web.ts' },
    }),
  );
  await writeFile(
    join(target, 'src/metadata/repository.json'),
    JSON.stringify({
      build: { targets },
      kind: 'library',
      purpose: 'Verify target synchronization.',
      schemaVersion: 1,
      summary: 'Fixture metadata.',
      title: 'Fixture',
    }),
  );
  return target;
}
