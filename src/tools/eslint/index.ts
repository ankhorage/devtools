/***
 * Create the shared strict ESLint flat configuration used by consuming repositories.
 *
 * The default `profile: 'auto'` reads the nearest `package.json` from `tsconfigRootDir` and uses
 * `@ankhorage/project-detector` to select overlapping project traits. React Native and Expo select
 * `react-native`, Next.js selects `next`, React selects `react`, and other projects use `base`.
 *
 * Every profile includes the shared TypeScript, import, unused-import, Prettier, security, and
 * quality rules. The common quality limits are 50 effective lines per function, 300 effective
 * lines per file, and modified cyclomatic complexity 15. React adds React and Hooks correctness
 * rules; Next.js composes React with Next recommended/Core Web Vitals rules; React Native composes
 * React with focused React Native rules.
 *
 * Repository-specific behavior stays additive: `additionalIgnores`, `restrictedImports`, and
 * `overrides` extend the central policy instead of replacing it. Narrow local overrides remain the
 * supported migration mechanism for legacy violations while organization-wide defaults stay
 * strict.
 *
 * @readme
 */
import { fixupPluginRules } from '@eslint/compat';
import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import type { Linter } from 'eslint';
import prettierConfig from 'eslint-config-prettier';
import functionalPlugin from 'eslint-plugin-functional';
import importPlugin from 'eslint-plugin-import';
import prettierPlugin from 'eslint-plugin-prettier';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import reactNativePlugin from 'eslint-plugin-react-native';
import securityPlugin from 'eslint-plugin-security';
import unusedImports from 'eslint-plugin-unused-imports';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

import { resolveEslintProfile } from './resolveEslintProfile.js';
import { createEslintSortingConfigs } from './sorting.js';
import type {
  DevtoolsConfigOptions,
  FlatConfigItem,
  ResolvedDevtoolsEslintProfile,
  RestrictedImport,
} from './types.js';

// Compatibility wrappers must retain identity across overlapping flat configurations.
const compatibleReactHooksPlugin = fixupPluginRules({ rules: reactHooksPlugin.rules });
const compatibleReactNativePlugin = fixupPluginRules(reactNativePlugin);
const javascriptImmutabilityRules: NonNullable<FlatConfigItem['rules']> = {
  'functional/no-let': 'error',
  'no-restricted-syntax': [
    'error',
    {
      message: 'Mutating an existing object or array is not allowed.',
      selector:
        ':matches(AssignmentExpression[left.type="MemberExpression"], UpdateExpression[argument.type="MemberExpression"], UnaryExpression[operator="delete"][argument.type="MemberExpression"])',
    },
    {
      message: 'Mutating array, Map, or Set data is not allowed.',
      selector:
        'CallExpression[callee.type="MemberExpression"][callee.property.name=/^(?:add|clear|copyWithin|delete|fill|pop|push|reverse|set|shift|sort|splice|unshift)$/]',
    },
  ],
};

export const defaultIgnores = [
  '**/ios/**',
  '**/android/**',
  '**/dist/**',
  '**/build/**',
  '**/.expo/**',
  '**/.agents/**',
  '**/.next/**',
  '**/node_modules/**',
  '**/package-lock.json',
  '**/paradox/**',
  '**/*.d.ts',
  '**/templates/**',
  '**/files/**',
] as const;

export const defaultRestrictedImports = [
  {
    message:
      "Forbidden in Ankhorage packages. Use '@ankhorage/react-native-reanimated-dnd-web' directly.",
    name: 'react-native-reanimated-dnd',
  },
] as const satisfies readonly RestrictedImport[];

interface NormalizedConfigOptions {
  readonly additionalIgnores: string[];
  readonly allowDefaultProject: string[];
  readonly files: string[];
  readonly immutabilityFiles: string[];
  readonly includePrettier: boolean;
  readonly javascriptFiles: string[];
  readonly overrides: FlatConfigItem[];
  readonly project: string[];
  readonly restrictedImports: RestrictedImport[];
  readonly tsconfigRootDir: string;
}

export function createConfig(options: DevtoolsConfigOptions): Linter.Config[] {
  const normalized = normalizeOptions(options);
  const profile = resolveEslintProfile(options);

  return defineConfig(
    { ignores: [...defaultIgnores, ...normalized.additionalIgnores] },
    { ...js.configs.recommended, files: [...normalized.files, ...normalized.javascriptFiles] },
    ...createTypeCheckedConfigs(normalized),
    createTypeScriptBaseConfig(normalized),
    ...createJavaScriptConfigs(normalized),
    ...createProfileConfigs(profile, [...normalized.files, ...normalized.javascriptFiles]),
    ...createImmutabilityConfigs(normalized),
    ...createEslintSortingConfigs(normalized.files, normalized.javascriptFiles),
    ...normalized.overrides,
    ...(normalized.includePrettier ? [prettierConfig] : []),
  );
}

function normalizeOptions(options: DevtoolsConfigOptions): NormalizedConfigOptions {
  return {
    additionalIgnores: options.additionalIgnores ?? [],
    allowDefaultProject: options.allowDefaultProject ?? [],
    files: options.files,
    includePrettier: options.includePrettier ?? true,
    immutabilityFiles:
      options.immutability === undefined
        ? []
        : (options.immutability.files ?? [...options.files, ...(options.javascriptFiles ?? [])]),
    javascriptFiles: options.javascriptFiles ?? [],
    overrides: [...(options.overrides ?? [])],
    project: options.project,
    restrictedImports: [...(options.restrictedImports ?? [])],
    tsconfigRootDir: options.tsconfigRootDir,
  };
}

/** Apply opt-in mutation and reassignment rules without changing the default configuration. */
function createImmutabilityConfigs(options: NormalizedConfigOptions): FlatConfigItem[] {
  if (options.immutabilityFiles.length === 0) return [];

  return [
    {
      files: options.immutabilityFiles.flatMap((immutabilityFile) =>
        options.files.map((sourceFile) => [immutabilityFile, sourceFile]),
      ),
      plugins: { functional: functionalPlugin },
      rules: {
        'functional/immutable-data': 'error',
        'functional/no-let': 'error',
      },
    },
    ...(options.javascriptFiles.length === 0
      ? []
      : [
          {
            files: options.immutabilityFiles.flatMap((immutabilityFile) =>
              options.javascriptFiles.map((sourceFile) => [immutabilityFile, sourceFile]),
            ),
            plugins: { functional: functionalPlugin },
            rules: javascriptImmutabilityRules,
          },
        ]),
  ];
}
function createTypeCheckedConfigs(options: NormalizedConfigOptions): FlatConfigItem[] {
  const configs = [
    ...tseslint.configs.recommendedTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
  ];
  return configs.map((config) => ({ ...config, files: options.files }));
}

function createTypeScriptBaseConfig(options: NormalizedConfigOptions): FlatConfigItem {
  return {
    files: options.files,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        allowDefaultProject: options.allowDefaultProject,
        ecmaFeatures: { jsx: true },
        project: options.project,
        tsconfigRootDir: options.tsconfigRootDir,
      },
    },
    plugins: {
      import: importPlugin,
      prettier: prettierPlugin,
      security: securityPlugin,
      'unused-imports': unusedImports,
    },
    rules: {
      ...createTypeScriptRules(),
      ...createImportRules(options),
      ...createQualityRules(),
      ...createSecurityRules(),
    },
  };
}

/*** Create the shared JavaScript policy without TypeScript project parsing. */
function createJavaScriptConfigs(options: NormalizedConfigOptions): FlatConfigItem[] {
  if (options.javascriptFiles.length === 0) return [];
  return [
    {
      files: options.javascriptFiles,
      plugins: {
        import: importPlugin,
        prettier: prettierPlugin,
        security: securityPlugin,
        'unused-imports': unusedImports,
      },
      rules: {
        ...createImportRules(options),
        ...createQualityRules(),
        ...createSecurityRules(),
      },
    },
  ];
}

function createTypeScriptRules(): NonNullable<FlatConfigItem['rules']> {
  return {
    '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
    '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-non-null-assertion': 'error',
    '@typescript-eslint/no-unnecessary-condition': 'error',
    '@typescript-eslint/no-unnecessary-type-arguments': 'error',
    '@typescript-eslint/no-unnecessary-type-constraint': 'error',
    '@typescript-eslint/no-unused-vars': 'off',
    '@typescript-eslint/prefer-as-const': 'error',
    '@typescript-eslint/prefer-destructuring': 'error',
    '@typescript-eslint/prefer-nullish-coalescing': 'error',
    '@typescript-eslint/prefer-optional-chain': 'error',
    '@typescript-eslint/prefer-readonly': 'error',
    'no-unused-vars': 'off',
  };
}

function createImportRules(options: NormalizedConfigOptions): NonNullable<FlatConfigItem['rules']> {
  return {
    'import/order': 'off',
    'no-console': 'off',
    'no-restricted-imports': [
      'error',
      { paths: [...defaultRestrictedImports, ...options.restrictedImports] },
    ],
    'prefer-destructuring': 'off',
    'prettier/prettier': 'error',
    'unused-imports/no-unused-imports': 'error',
    'unused-imports/no-unused-vars': [
      'error',
      { args: 'after-used', argsIgnorePattern: '^_', vars: 'all', varsIgnorePattern: '^_' },
    ],
  };
}

function createQualityRules(): NonNullable<FlatConfigItem['rules']> {
  return {
    complexity: ['error', { max: 15, variant: 'modified' }],
    'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
    'max-lines-per-function': ['error', { max: 50, skipBlankLines: true, skipComments: true }],
  };
}

function createSecurityRules(): NonNullable<FlatConfigItem['rules']> {
  return {
    'security/detect-non-literal-require': 'error',
    'security/detect-object-injection': 'warn',
  };
}

function createProfileConfigs(
  profile: ResolvedDevtoolsEslintProfile,
  files: string[],
): FlatConfigItem[] {
  if (profile === 'base') return [];

  const reactConfig = createReactConfig(files);
  if (profile === 'next') return [reactConfig, createNextConfig(files)];
  if (profile === 'react-native') return [reactConfig, createReactNativeConfig(files)];
  return [reactConfig];
}

function createReactConfig(files: string[]): FlatConfigItem {
  return {
    files,
    plugins: {
      react: reactPlugin,
      'react-hooks': compatibleReactHooksPlugin,
    },
    rules: {
      'react-hooks/exhaustive-deps': 'error',
      'react-hooks/immutability': 'error',
      'react-hooks/purity': 'error',
      'react-hooks/refs': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/set-state-in-effect': 'error',
      'react-hooks/set-state-in-render': 'error',
      'react-hooks/static-components': 'error',
      'react/no-danger': 'error',
    },
    settings: { react: { version: 'detect' } },
  };
}

/*** Add Next.js rules without re-registering React, Hooks, TypeScript, or import plugins. */
function createNextConfig(files: string[]): FlatConfigItem {
  return {
    files,
    plugins: { '@next/next': nextPlugin },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
    },
  };
}

function createReactNativeConfig(files: string[]): FlatConfigItem {
  return {
    files,
    plugins: { 'react-native': compatibleReactNativePlugin },
    rules: {
      'react-native/no-inline-styles': 'warn',
      'react-native/no-single-element-style-arrays': 'error',
      'react-native/no-unused-styles': 'error',
    },
  };
}

export type {
  DevtoolsConfigOptions,
  DevtoolsEslintProfile,
  FlatConfigItem,
  ImmutabilityPolicy,
  ResolvedDevtoolsEslintProfile,
  RestrictedImport,
} from './types.js';
