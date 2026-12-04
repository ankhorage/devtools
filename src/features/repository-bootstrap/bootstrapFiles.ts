import type { ManagedFileDefinition } from '../managed-files/managedFiles.js';

export const bootstrapFiles = [
  {
    relativePath: 'paradox.config.json',
    mode: 'create-only',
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
