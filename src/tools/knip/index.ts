/***
 * Build shared Knip configuration while preserving repository-specific discovery.
 *
 * `createKnipConfig` keeps Knip zero-config discovery. Repositories can add narrow entries, project globs, ignored files,
 * binaries, dependencies, and workspace overrides without duplicating the shared Knip version.
 *
 * `createKnipMonorepoConfig` adds a root workspace plus conventional `packages/*` and `apps/*`
 * workspace globs. Callers can override those globs, provide workspace defaults, and replace or
 * extend individual workspace configuration deterministically.
 *
 * @readme
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { KnipConfig } from 'knip';

import { EXAMPLES_ESLINT_OWNERSHIP_MARKER } from '../../constants/eslint.js';

export interface DevtoolsKnipWorkspaceConfigOptions {
  readonly entry?: string[];
  readonly project?: string[];
  readonly ignore?: string[];
  readonly ignoreBinaries?: string[];
  readonly ignoreDependencies?: (string | RegExp)[];
  readonly ignoreFiles?: string[];
}

export interface DevtoolsKnipConfigOptions extends DevtoolsKnipWorkspaceConfigOptions {
  readonly workspaces?: Record<string, DevtoolsKnipWorkspaceConfigOptions>;
}

export interface DevtoolsKnipMonorepoConfigOptions {
  readonly root?: DevtoolsKnipWorkspaceConfigOptions;
  readonly workspaceDefaults?: DevtoolsKnipWorkspaceConfigOptions;
  readonly workspaceGlobs?: string[];
  readonly workspaces?: Record<string, DevtoolsKnipWorkspaceConfigOptions>;
}

const DEFAULT_MONOREPO_WORKSPACE_GLOBS = ['packages/*', 'apps/*'] as const;
const MANAGED_EXAMPLES_ESLINT_CONFIG = 'eslint.examples.config.mjs';
const MANAGED_ESLINT_CONFIG = 'eslint.config.mjs';
const MANAGED_SKILL_SCRIPT_GLOB = '.agents/skills/*/scripts/**/*.ts';
const MANAGED_TOOL_ENTRYPOINTS = [
  '.prettierrc.js',
  'eslint.local.config.mjs',
  'prettier.local.config.js',
] as const;
const OPTIONAL_EXAMPLES_ENTRY = 'examples/*/index.ts';

/*** Build shared Knip configuration while preserving repository-specific discovery. */
export function createKnipConfig(options: DevtoolsKnipConfigOptions = {}): KnipConfig {
  const entry = [
    ...(filterOptionalPath(options.entry, OPTIONAL_EXAMPLES_ENTRY, hasExamplesIndexEntry()) ?? []),
    ...getManagedToolEntrypoints(),
  ];
  const ignoredFiles = [
    ...(hasManagedSkillScripts() ? [MANAGED_SKILL_SCRIPT_GLOB] : []),
    ...(filterOptionalPath(
      options.ignoreFiles,
      MANAGED_EXAMPLES_ESLINT_CONFIG,
      existsSync(MANAGED_EXAMPLES_ESLINT_CONFIG),
    ) ?? []),
    ...(hasManagedExamplesEslintConfig() ? [MANAGED_EXAMPLES_ESLINT_CONFIG] : []),
  ];
  return {
    ...(entry.length === 0 ? {} : { entry: [...new Set(entry)] }),
    ...(options.project === undefined ? {} : { project: options.project }),
    ...(options.ignore === undefined ? {} : { ignore: options.ignore }),
    ...(options.ignoreBinaries === undefined ? {} : { ignoreBinaries: options.ignoreBinaries }),
    ...(options.ignoreDependencies === undefined
      ? {}
      : { ignoreDependencies: options.ignoreDependencies }),
    ...(ignoredFiles.length === 0 ? {} : { ignoreFiles: [...new Set(ignoredFiles)] }),
    ...(options.workspaces === undefined ? {} : { workspaces: options.workspaces }),
  } satisfies KnipConfig;
}

/*** Return externally executed managed-tool and canonical Worker entrypoints. */
function getManagedToolEntrypoints(): string[] {
  return [
    ...MANAGED_TOOL_ENTRYPOINTS.filter((entry) => existsSync(entry)),
    ...(existsSync(MANAGED_ESLINT_CONFIG) && !hasKnipEslintPluginEnabler()
      ? [MANAGED_ESLINT_CONFIG]
      : []),
    ...(hasCanonicalWorkerEntrypoint() ? ['src/worker/index.ts'] : []),
  ];
}

/***
 * Report whether the package declares an ESLint dependency that enables Knip's ESLint plugin.
 * Repositories that receive ESLint only through Devtools lack one, so Knip would not otherwise
 * discover their managed `eslint.config.mjs`.
 */
function hasKnipEslintPluginEnabler(): boolean {
  if (!existsSync('package.json')) return false;
  const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as Record<
    'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies',
    Record<string, unknown> | undefined
  >;
  return [
    packageJson.dependencies,
    packageJson.devDependencies,
    packageJson.peerDependencies,
    packageJson.optionalDependencies,
  ].some(
    (dependencies) =>
      dependencies !== undefined && ('eslint' in dependencies || '@eslint/js' in dependencies),
  );
}

/*** Report whether the package Worker build executes the canonical Worker entrypoint. */
function hasCanonicalWorkerEntrypoint(): boolean {
  if (!existsSync('package.json') || !existsSync('src/worker/index.ts')) return false;
  const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
    scripts?: Record<string, unknown>;
  };
  return Object.values(packageJson.scripts ?? {}).some(
    (script) =>
      typeof script === 'string' &&
      /(?:^|&&|;)\s*bun\s+build\s+src\/worker\/index\.ts(?:\s|$)/u.test(script),
  );
}

/*** Retain an optional ignored path only when the target repository contains it. */
function filterOptionalPath(
  paths: string[] | undefined,
  optionalPath: string,
  isPresent: boolean,
): string[] | undefined {
  return paths === undefined || isPresent ? paths : paths.filter((path) => path !== optionalPath);
}

/*** Report whether a conventional starter example entry exists. */
function hasExamplesIndexEntry(): boolean {
  if (!existsSync('examples')) return false;
  return readdirSync('examples', { withFileTypes: true }).some(
    (entry) => entry.isDirectory() && existsSync(join('examples', entry.name, 'index.ts')),
  );
}

/*** Report whether a managed skill contains a TypeScript script, including nested script directories. */
function hasManagedSkillScripts(): boolean {
  const skillsDirectory = '.agents/skills';
  if (!existsSync(skillsDirectory)) return false;
  return readdirSync(skillsDirectory, { withFileTypes: true }).some(
    (skill) =>
      skill.isDirectory() && containsTypeScriptFile(join(skillsDirectory, skill.name, 'scripts')),
  );
}

/*** Report whether a directory tree contains a TypeScript file. */
function containsTypeScriptFile(directory: string): boolean {
  if (!existsSync(directory)) return false;
  return readdirSync(directory, { withFileTypes: true }).some((entry) =>
    entry.isDirectory()
      ? containsTypeScriptFile(join(directory, entry.name))
      : entry.isFile() && entry.name.endsWith('.ts'),
  );
}

/*** Build shared monorepo Knip configuration. */
export function createKnipMonorepoConfig(
  options: DevtoolsKnipMonorepoConfigOptions = {},
): KnipConfig {
  const explicitWorkspaces = options.workspaces ?? {};
  const workspaceGlobs = options.workspaceGlobs ?? [...DEFAULT_MONOREPO_WORKSPACE_GLOBS];
  const explicit = new Map(Object.entries(explicitWorkspaces));
  const workspaces = Object.fromEntries<DevtoolsKnipWorkspaceConfigOptions>([
    ['.', options.root ?? {}],
    ...workspaceGlobs.map(
      (workspaceGlob) =>
        [
          workspaceGlob,
          { ...(options.workspaceDefaults ?? {}), ...(explicit.get(workspaceGlob) ?? {}) },
        ] as const,
    ),
    ...explicit,
  ]);

  return createKnipConfig({ workspaces });
}

/*** Report whether the examples ESLint config is owned by Devtools. */
function hasManagedExamplesEslintConfig(): boolean {
  return (
    existsSync(MANAGED_EXAMPLES_ESLINT_CONFIG) &&
    readFileSync(MANAGED_EXAMPLES_ESLINT_CONFIG, 'utf8').startsWith(
      EXAMPLES_ESLINT_OWNERSHIP_MARKER,
    )
  );
}
