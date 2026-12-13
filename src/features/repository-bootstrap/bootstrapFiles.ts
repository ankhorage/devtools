import type { ManagedFileDefinition } from '../managed-files/managedFiles.js';

const supportedParadoxConfigFiles = [
  'paradox.config.ts',
  'paradox.config.js',
  'paradox.config.mjs',
  'paradox.config.cjs',
] as const;

export const bootstrapFiles = [
  {
    contents: `{
  "$schema": "https://unpkg.com/@ankhorage/paradox@0.7.0/schema/paradox.config.schema.json",
  "mode": "write",
  "output": {
    "dir": "docs"
  }
}
`,
    isApplicable: shouldInitializeParadoxConfigAsync,
    mode: 'create-only',
    relativePath: 'paradox.config.json',
  },
  {
    contents: 'export {};\n',
    mode: 'create-only',
    relativePath: 'src/index.ts',
  },
  {
    contents: `import { expect, test } from 'bun:test';

import * as entrypoint from './index.js';

test('loads the package entrypoint', () => {
  expect(entrypoint).toBeDefined();
});
`,
    mode: 'create-only',
    relativePath: 'src/index.test.ts',
  },
  {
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
    mode: 'create-only',
    relativePath: 'tsconfig.json',
  },
  {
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
    mode: 'create-only',
    relativePath: 'tsconfig.build.json',
  },
  {
    contents: '# Changelog\n',
    mode: 'create-only',
    relativePath: 'CHANGELOG.md',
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
