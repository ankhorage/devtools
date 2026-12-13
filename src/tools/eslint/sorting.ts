/***
 * Compose the explicit source and JSON sorting policy owned by Devtools ESLint.
 *
 * Perfectionist applies only the listed source rules with natural ascending order. Imports retain
 * side-effect boundaries and preserve explicit object partitions. JSON sorting is deliberately
 * path-scoped: package metadata maps, TypeScript configuration objects, and locale dictionaries
 * are deterministic, while exports, imports, lockfiles, generated artifacts, and other
 * potentially ordered JSON data are left unchanged. Consumers can add an owner-authorized narrow
 * exception through their trailing `eslint.local.config.mjs` entry.
 */
import jsonc from 'eslint-plugin-jsonc';
import perfectionist from 'eslint-plugin-perfectionist';
import * as jsoncParser from 'jsonc-eslint-parser';

import { managedTypeScriptConfigPaths } from '../../features/build-targets/application/managedTypeScriptConfigPaths.js';

import type { FlatConfigItem } from './types.js';

const JSON_FILES = ['**/*.json'];
const JSONC_FILES = ['**/*.jsonc'];
const PACKAGE_JSON_FILES = ['**/package.json'];
const TSCONFIG_FILES = ['**/tsconfig*.json', '**/tsconfig*.jsonc'];
const TRANSLATION_FILES = [
  '**/i18n/**/*.{json,jsonc}',
  '**/locales/**/*.{json,jsonc}',
  '**/translations/**/*.{json,jsonc}',
];

const PACKAGE_ROOT_KEY_ORDER = [
  'name',
  'version',
  'description',
  'keywords',
  'license',
  'author',
  'homepage',
  'repository',
  'bugs',
  'private',
  'type',
  'engines',
  'packageManager',
  'publishConfig',
  'sideEffects',
  'main',
  'module',
  'types',
  'exports',
  'imports',
  'bin',
  'files',
  'ankh',
  'scripts',
  'dependencies',
  'peerDependencies',
  'peerDependenciesMeta',
  'optionalDependencies',
  'devDependencies',
  'overrides',
  'resolutions',
] as const;

/*** Create source and JSON sorting configurations without enabling plugin presets. */
export function createEslintSortingConfigs(
  typescriptFiles: readonly string[],
  javascriptFiles: readonly string[],
): FlatConfigItem[] {
  return [
    createSourceSortingConfig(typescriptFiles),
    ...(javascriptFiles.length === 0 ? [] : [createSourceSortingConfig(javascriptFiles)]),
    createJsonConfig(JSON_FILES, 'JSON'),
    createJsonConfig(JSONC_FILES, 'JSONC'),
    createPackageJsonSortingConfig(),
    createTsconfigSortingConfig(),
    createManagedTsconfigSortingExclusion(),
    createTranslationSortingConfig(),
  ];
}

/*** Leave Devtools-generated TypeScript configs under their owning renderer rather than sorting them directly. */
function createManagedTsconfigSortingExclusion(): FlatConfigItem {
  return {
    files: Object.values(managedTypeScriptConfigPaths),
    rules: { 'jsonc/sort-keys': 'off' },
  };
}

/*** Configure the selected Perfectionist rules for one executable source scope. */
function createSourceSortingConfig(files: readonly string[]): FlatConfigItem {
  return {
    files: [...files],
    plugins: { perfectionist },
    rules: {
      'perfectionist/sort-array-includes': ['error', naturalAscending],
      'perfectionist/sort-export-attributes': ['error', naturalAscending],
      'perfectionist/sort-exports': ['error', naturalAscending],
      'perfectionist/sort-import-attributes': ['error', naturalAscending],
      'perfectionist/sort-imports': ['error', importOrder],
      'perfectionist/sort-interfaces': ['error', objectTypeOrder],
      'perfectionist/sort-jsx-props': ['error', jsxPropOrder],
      'perfectionist/sort-named-exports': ['error', naturalAscending],
      'perfectionist/sort-named-imports': ['error', naturalAscending],
      'perfectionist/sort-object-types': ['error', objectTypeOrder],
      'perfectionist/sort-objects': ['error', ...unsafeObjectOrders, objectOrder],
      'perfectionist/sort-union-types': ['error', naturalAscending],
    },
  };
}

/*** Configure JSON syntax validation through jsonc-eslint-parser without sorting every object. */
function createJsonConfig(files: readonly string[], jsonSyntax: 'JSON' | 'JSONC'): FlatConfigItem {
  return {
    files: [...files],
    languageOptions: { parser: jsoncParser, parserOptions: { jsonSyntax } },
    plugins: { jsonc },
    rules: { 'jsonc/no-dupe-keys': 'error' },
  };
}

/*** Sort only package manifest fields whose order is specified by the manifest contract. */
function createPackageJsonSortingConfig(): FlatConfigItem {
  return {
    files: PACKAGE_JSON_FILES,
    rules: {
      'jsonc/sort-array-values': [
        'error',
        { order: { natural: true, type: 'asc' }, pathPattern: '^keywords$' },
      ],
      'jsonc/sort-keys': [
        'error',
        {
          order: [...PACKAGE_ROOT_KEY_ORDER, { keyPattern: '.*', order: { type: 'ignore' } }],
          pathPattern: '^$',
        },
        {
          order: { natural: true, type: 'asc' },
          pathPattern:
            '^(scripts|dependencies|peerDependencies|peerDependenciesMeta|optionalDependencies|devDependencies)$',
        },
      ],
    },
  };
}

/*** Sort TypeScript configuration keys while retaining path-map and array evaluation order. */
function createTsconfigSortingConfig(): FlatConfigItem {
  return {
    files: TSCONFIG_FILES,
    languageOptions: { parser: jsoncParser, parserOptions: { jsonSyntax: 'JSONC' } },
    rules: {
      'jsonc/sort-keys': [
        'error',
        { order: { type: 'ignore' }, pathPattern: '^compilerOptions\\.paths$' },
        { order: { natural: true, type: 'asc' }, pathPattern: '^(|compilerOptions)$' },
      ],
    },
  };
}

/*** Sort translation dictionaries, whose property order has no runtime meaning. */
function createTranslationSortingConfig(): FlatConfigItem {
  return {
    files: TRANSLATION_FILES,
    rules: { 'jsonc/sort-keys': ['error', 'asc', { natural: true }] },
  };
}

const naturalAscending = { order: 'asc', type: 'natural' } as const;

const importOrder = {
  ...naturalAscending,
  customGroups: [{ elementNamePattern: '^@ankhorage(?:/|$)', groupName: 'ankhorage' }],
  groups: [
    ['value-builtin', 'type-builtin'],
    ['value-external', 'type-external'],
    'ankhorage',
    ['value-internal', 'type-internal'],
    ['value-parent', 'type-parent'],
    ['value-sibling', 'type-sibling'],
    ['value-index', 'type-index'],
    'unknown',
  ],
  internalPattern: ['^@/'],
  sortSideEffects: false,
} as const;

const objectOrder = {
  ...naturalAscending,
  groups: ['property', 'method'],
  partitionByComment: true,
  partitionByComputedKey: true,
  partitionByNewLine: true,
  useConfigurationIf: {
    declarationMatchesPattern: '^[A-Za-z_$][\\w$]*$',
    objectType: 'non-destructured',
  },
} as const;

const unsafeObjectOrders = [
  'CallExpression',
  'NewExpression',
  'AssignmentExpression',
  'AwaitExpression',
  'UpdateExpression',
  'YieldExpression',
  'TaggedTemplateExpression',
].map((expressionType) => ({
  ...objectOrder,
  type: 'unsorted' as const,
  useConfigurationIf: {
    ...objectOrder.useConfigurationIf,
    matchesAstSelector: `ObjectExpression:has(${expressionType})`,
  },
}));

const objectTypeOrder = {
  ...naturalAscending,
  groups: [
    'required-property',
    'optional-property',
    'required-method',
    'optional-method',
    'index-signature',
    'member',
  ],
} as const;

const jsxPropOrder = {
  ...naturalAscending,
  customGroups: [{ elementNamePattern: '^(?:handle|on)[A-Z]', groupName: 'handler' }],
  groups: ['shorthand-prop', 'prop', 'handler'],
} as const;
