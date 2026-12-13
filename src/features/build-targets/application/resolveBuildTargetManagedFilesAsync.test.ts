import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { inspectManagedFiles, syncManagedFiles } from '../../managed-files/managedFiles.js';

import { resolveBuildTargetManagedFilesAsync } from './resolveBuildTargetManagedFilesAsync.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

test('generates isolated native and web TypeScript roots from explicit source inputs', async () => {
  const target = await createTargetAsync();
  const definitions = await resolveBuildTargetManagedFilesAsync(target);

  expect(definitions.map((definition) => definition.relativePath)).toEqual([
    'tsconfig.base.json',
    'tsconfig.native.json',
    'tsconfig.web.json',
  ]);
  await syncManagedFiles(target, definitions, { dryRun: false });
  const firstConfigContents = await Promise.all(
    ['tsconfig.base.json', 'tsconfig.native.json', 'tsconfig.web.json'].map(async (path) =>
      readFile(join(target, path), 'utf8'),
    ),
  );
  expect(await readFile(join(target, 'tsconfig.native.json'), 'utf8')).toContain(
    '"files": ["src/index.ts"]',
  );
  expect(await readFile(join(target, 'tsconfig.web.json'), 'utf8')).toContain(
    '"files": ["src/web.ts"]',
  );
  expect(await readFile(join(target, 'tsconfig.web.json'), 'utf8')).not.toContain('"include"');
  expect(await inspectManagedFiles(target, definitions)).toEqual([
    { relativePath: 'tsconfig.base.json', state: 'current' },
    { relativePath: 'tsconfig.native.json', state: 'current' },
    { relativePath: 'tsconfig.web.json', state: 'current' },
  ]);
  await syncManagedFiles(target, definitions, { dryRun: false });
  const secondConfigContents = await Promise.all(
    ['tsconfig.base.json', 'tsconfig.native.json', 'tsconfig.web.json'].map(async (path) =>
      readFile(join(target, path), 'utf8'),
    ),
  );
  expect(secondConfigContents).toEqual(firstConfigContents);
});

test('supports one declared TypeScript target without dereferencing the absent target', async () => {
  const target = await createTargetAsync({ build: { targets: { native: nativeTarget } } });
  const definitions = await resolveBuildTargetManagedFilesAsync(target);

  expect(definitions.map((definition) => definition.relativePath)).toEqual([
    'tsconfig.base.json',
    'tsconfig.native.json',
  ]);
});

test('rejects invalid metadata instead of treating it as an absent target declaration', async () => {
  const target = await createTargetAsync({
    build: { targets: { native: { language: 'typescript' } } },
  });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'Invalid repository metadata at src/metadata/repository.json.',
  );
});

test('rejects unsupported target identifiers without inferring a platform role', async () => {
  const target = await createTargetAsync({
    build: { targets: { browser: webTarget } },
  });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'Unsupported build target: browser.',
  );
});

test('rejects targets whose public export omits their declared artifact output', async () => {
  const target = await createTargetAsync();
  await writePackageAsync(target, {
    '.': {
      import: './dist/index.js',
      'react-native': './dist/index.js',
      types: './dist/index.d.ts',
    },
    './web': {
      import: './src/web.ts',
      types: './src/web.ts',
    },
  });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'Build target ./web does not publish artifacts from web-dist.',
  );
});

test('rejects targets without explicit compiler source inputs', async () => {
  const target = await createTargetAsync();
  await writeMetadataAsync(target, {
    build: { targets: { native: { ...nativeTarget, sources: undefined } } },
  });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'Build target . requires explicit sources.entries or sources.include.',
  );
});

test('validates an explicit builder script key without inspecting its command text', async () => {
  const target = await createTargetAsync();
  await writePackageAsync(target, defaultExports, { build: 'bun scripts/build.ts' });

  await expectFailureAsync(
    resolveBuildTargetManagedFilesAsync(target),
    'Build target ./web references a missing builder script: build:web-components.',
  );
});

test('accepts the Surface universal export shape with independently declared compiler inputs', async () => {
  const target = await createTargetAsync({ build: { targets: { native: nativeTarget } } });
  await writePackageAsync(target, surfaceExports, { build: 'bun x tsc -p tsconfig.build.json' });

  const definitions = await resolveBuildTargetManagedFilesAsync(target);

  expect(definitions.map((definition) => definition.relativePath)).toEqual([
    'tsconfig.base.json',
    'tsconfig.native.json',
  ]);
});

test('accepts the ZORA web artifact shape and custom Bun builder through explicit include inputs', async () => {
  const target = await createTargetAsync({ build: { targets: { web: zoraWebTarget } } });
  await writePackageAsync(target, zoraExports, {
    build: 'bun x tsc -p tsconfig.json && bun scripts/build-web-components.ts',
    'build:web-components': 'bun scripts/build-web-components.ts',
  });

  const definitions = await resolveBuildTargetManagedFilesAsync(target);
  const webDefinition = definitions.find(
    (definition) => definition.relativePath === 'tsconfig.web.json',
  );

  expect(webDefinition?.contents).toContain('"include": ["src/features/web/**/*.ts"]');
  expect(webDefinition?.contents).not.toContain('"files"');
});

test('removes only marked target configs after targets are removed', async () => {
  const target = await createTargetAsync();
  await syncManagedFiles(target, await resolveBuildTargetManagedFilesAsync(target), {
    dryRun: false,
  });
  await writeMetadataAsync(target, {});

  const definitions = await resolveBuildTargetManagedFilesAsync(target);
  expect(await inspectManagedFiles(target, definitions)).toEqual([
    { relativePath: 'tsconfig.base.json', state: 'obsolete' },
    { relativePath: 'tsconfig.native.json', state: 'obsolete' },
    { relativePath: 'tsconfig.web.json', state: 'obsolete' },
  ]);
  expect(await syncManagedFiles(target, definitions, { dryRun: false })).toEqual([
    { action: 'removed', relativePath: 'tsconfig.base.json' },
    { action: 'removed', relativePath: 'tsconfig.native.json' },
    { action: 'removed', relativePath: 'tsconfig.web.json' },
  ]);
});

test('refuses to overwrite an author-owned target config', async () => {
  const target = await createTargetAsync();
  await writeFile(join(target, 'tsconfig.native.json'), '{}\n');

  await expectFailureAsync(
    inspectManagedFiles(target, await resolveBuildTargetManagedFilesAsync(target)),
    'Failed to inspect managed file',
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

const zoraWebTarget = {
  ...webTarget,
  entry: './web/*',
  sources: { include: ['src/features/web/**/*.ts'] },
};

/*** Create a repository fixture with explicit compiler inputs and target-aware package scripts. */
async function createTargetAsync(
  metadata: Record<string, unknown> = {
    build: { targets: { native: nativeTarget, web: webTarget } },
  },
): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-build-targets-');
  temporaryDirectories.push(target);
  await mkdir(join(target, 'src/metadata'), { recursive: true });
  await mkdir(join(target, 'src/features/web'), { recursive: true });
  await writeFile(join(target, 'src/index.ts'), 'export {};\n');
  await writeFile(join(target, 'src/web.ts'), 'export {};\n');
  await writePackageAsync(target, defaultExports);
  await writeMetadataAsync(target, metadata);
  return target;
}

const defaultExports = {
  '.': {
    import: './dist/index.js',
    'react-native': './dist/index.js',
    types: './dist/index.d.ts',
  },
  './web': {
    browser: './web-dist/index.js',
    import: './web-dist/index.js',
    types: './web-dist/index.d.ts',
  },
};

const defaultScripts = {
  build: 'bun x tsc -p tsconfig.build.json',
  'build:web-components': 'bun scripts/build-web-components.ts',
};

const surfaceExports = {
  '.': {
    browser: './dist/index.js',
    default: './dist/index.js',
    import: './dist/index.js',
    'react-native': './dist/index.js',
    types: './dist/index.d.ts',
  },
};

const zoraExports = {
  './web/*': {
    default: './web-dist/components/*/index.js',
    import: './web-dist/components/*/index.js',
    types: './web-dist/components/*/index.d.ts',
  },
};

/*** Write the author-owned manifest facts that prove target sources, artifacts, and build ownership. */
async function writePackageAsync(
  target: string,
  exports: Record<string, Record<string, string>>,
  scripts: Record<string, string> = defaultScripts,
): Promise<void> {
  await writeFile(
    join(target, 'package.json'),
    `${JSON.stringify({ exports, scripts }, null, 2)}\n`,
  );
}

/*** Write complete authored repository metadata around one build declaration under test. */
async function writeMetadataAsync(
  target: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  await writeFile(
    join(target, 'src/metadata/repository.json'),
    `${JSON.stringify({ kind: 'library', purpose: 'Verify target synchronization.', schemaVersion: 1, summary: 'Fixture metadata.', title: 'Fixture', ...metadata }, null, 2)}\n`,
  );
}
