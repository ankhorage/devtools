import type { ManagedFileDefinition } from '../managed-files/managedFiles.js';

const supportedParadoxConfigFiles = [
  'paradox.config.ts',
  'paradox.config.js',
  'paradox.config.mjs',
  'paradox.config.cjs',
] as const;

export const bootstrapFiles = [
  {
    relativePath: 'paradox.config.json',
    mode: 'create-only',
    isApplicable: shouldInitializeParadoxConfigAsync,
    contents: `{
  "$schema": "https://unpkg.com/@ankhorage/paradox@0.7.0/schema/paradox.config.schema.json",
  "mode": "write",
  "output": {
    "dir": "docs"
  }
}
`,
  },
  {
    relativePath: 'src/index.ts',
    mode: 'create-only',
    contents: 'export {};\n',
  },
  {
    relativePath: 'src/index.test.ts',
    mode: 'create-only',
    contents: `import { expect, test } from 'bun:test';

import * as entrypoint from './index.js';

test('loads the package entrypoint', () => {
  expect(entrypoint).toBeDefined();
});
`,
  },
  {
    relativePath: 'tsconfig.json',
    mode: 'create-only',
    contents: `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "forceConsistentCasingInFileNames": true,
    "types": ["bun", "node"],
    "noEmit": true
  },
  "include": ["src/**/*.ts"]
}
`,
  },
  {
    relativePath: 'tsconfig.build.json',
    mode: 'create-only',
    contents: `{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "noEmit": false,
    "declaration": true,
    "rootDir": "src",
    "outDir": "dist"
  },
  "exclude": ["**/*.test.ts", "**/*.spec.ts"]
}
`,
  },
  {
    relativePath: 'CHANGELOG.md',
    mode: 'create-only',
    contents: '# Changelog\n',
  },
] as const satisfies readonly ManagedFileDefinition[];

/*** Create JSON configuration only when the package has no other supported Paradox configuration. */
async function shouldInitializeParadoxConfigAsync(targetDirectory: string): Promise<boolean> {
  const existingConfigurations = await Promise.all(
    supportedParadoxConfigFiles.map(
      async (filename) => await Bun.file(`${targetDirectory}/${filename}`).exists(),
    ),
  );
  return !existingConfigurations.some(Boolean);
}
