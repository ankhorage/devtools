/***
 * Synchronize the consumer `package.json` contract owned by `@ankhorage/devtools`.
 *
 * Package synchronization is merge-aware. It installs the current `@ankhorage/devtools` version
 * as a development dependency for every consumer, including `@ankhorage/ankh`. Individually
 * installed toolchain packages that devtools now owns are removed, and the canonical `devtools:*`
 * tool scripts are written.
 * Unrelated manifest fields, scripts, dependencies, and metadata are preserved.
 *
 * Status compares only the fields owned by this contract, so unrelated repository customization
 * does not count as drift. `--dry-run` reports whether `package.json` would be created or updated
 * without writing it, and repeated synchronization is idempotent.
 *
 * @readme
 */
import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import type {
  ManagedFileStatus,
  ManagedFileSyncResult,
} from '../../features/managed-files/managedFiles.js';
import { applyBunRuntimePolicy } from '../../policy/applyBunRuntimePolicy.js';
import {
  type BunRuntimePolicy,
  resolveBunRuntimePolicyAsync,
} from '../../policy/resolveBunRuntimePolicyAsync.js';

import { assertToolchainVersions } from './assertToolchainVersions.js';
import { hasCurrentBunRuntimePolicy } from './hasCurrentBunRuntimePolicy.js';
import { isChangesetsEnabled } from './isChangesetsEnabled.js';
import { isCompatibleDevtoolsRange } from './isCompatibleDevtoolsRange.js';
import { migrateLegacyDevtoolsScripts } from './migrateLegacyDevtoolsScripts.js';
import { readPackageManifestAsync } from './readPackageManifestAsync.js';
import { resolvePackageCapabilitiesAsync } from './resolvePackageCapabilitiesAsync.js';
import { sortScripts } from './sortScripts.js';
import {
  applyStandaloneTypeScriptScripts,
  hasStandaloneTypeScriptScripts,
} from './standaloneTypeScriptScripts.js';
const PACKAGE_PATH = 'package.json';
const STANDARD_SCRIPTS = {
  'devtools:fallow:check': 'ankh devtools fallow check',
  'devtools:format:apply': 'ankh devtools format apply',
  'devtools:format:check': 'ankh devtools format check',
  'devtools:knip:check': 'ankh devtools knip check',
  'devtools:lint:apply': 'ankh devtools lint apply',
  'devtools:lint:check': 'ankh devtools lint check',
} as const;

const DEVTOOLS_OWNED_DEV_DEPENDENCIES = [
  '@eslint/js',
  'eslint',
  'eslint-config-prettier',
  'eslint-plugin-import',
  'eslint-plugin-jsonc',
  'eslint-plugin-perfectionist',
  'eslint-plugin-prettier',
  'eslint-plugin-react',
  'eslint-plugin-react-hooks',
  'eslint-plugin-react-native',
  'eslint-plugin-security',
  'eslint-plugin-unused-imports',
  'jsonc-eslint-parser',
  'knip',
  'prettier',
  'typescript-eslint',
] as const;

interface PackageManifestSnapshot {
  readonly changesetsConfigExists: boolean;
  readonly exists: boolean;
  readonly manifest: Record<string, unknown>;
}

/*** Inspect whether the Devtools-owned package manifest contract is current. */
export async function inspectPackageManifest(
  targetDirectory: string,
  devtoolsVersion: string,
): Promise<ManagedFileStatus> {
  const snapshot = await readPackageManifest(targetDirectory);
  const bunPolicy = await resolveBunRuntimePolicyAsync(targetDirectory);
  if (!snapshot.exists) {
    return { relativePath: PACKAGE_PATH, state: 'missing' };
  }

  return {
    relativePath: PACKAGE_PATH,
    state: (await isManagedPackageContractCurrentAsync(
      snapshot.manifest,
      devtoolsVersion,
      snapshot.changesetsConfigExists,
      targetDirectory,
      bunPolicy,
    ))
      ? 'current'
      : 'outdated',
  };
}

/*** Synchronize the Devtools-owned package manifest fields. */
export async function syncPackageManifest(
  targetDirectory: string,
  devtoolsVersion: string,
  options: { readonly dryRun: boolean },
): Promise<ManagedFileSyncResult> {
  const snapshot = await readPackageManifest(targetDirectory);
  const bunPolicy = await resolveBunRuntimePolicyAsync(targetDirectory);
  assertToolchainVersions(snapshot.manifest, devtoolsVersion, bunPolicy);
  migrateLegacyDevtoolsScripts(toRecord(snapshot.manifest.scripts));
  if (
    snapshot.exists &&
    (await isManagedPackageContractCurrentAsync(
      snapshot.manifest,
      devtoolsVersion,
      snapshot.changesetsConfigExists,
      targetDirectory,
      bunPolicy,
    ))
  ) {
    return { action: 'unchanged', relativePath: PACKAGE_PATH };
  }

  if (options.dryRun) {
    return {
      action: snapshot.exists ? 'would-update' : 'would-create',
      relativePath: PACKAGE_PATH,
    };
  }

  let updatedManifest = applyManagedPackageContract(
    snapshot.manifest,
    devtoolsVersion,
    snapshot.changesetsConfigExists,
    bunPolicy,
  );
  if (await Bun.file(resolve(targetDirectory, 'src/index.ts')).exists()) {
    updatedManifest = applyStandaloneTypeScriptScripts(updatedManifest);
  }
  const capabilities = await resolvePackageCapabilitiesAsync(targetDirectory, snapshot.manifest);
  if (capabilities !== undefined)
    updatedManifest = applyManagedPackageCapabilities(updatedManifest, capabilities);
  updatedManifest = { ...updatedManifest, scripts: sortScripts(toRecord(updatedManifest.scripts)) };
  await writeFile(
    resolve(targetDirectory, PACKAGE_PATH),
    `${JSON.stringify(updatedManifest, null, 2)}\n`,
    'utf8',
  );
  return {
    action: snapshot.exists ? 'updated' : 'created',
    relativePath: PACKAGE_PATH,
  };
}

/*** Apply the Devtools-owned package scripts, dependencies, and Bun runtime policy. */
export function applyManagedPackageContract(
  manifest: Record<string, unknown>,
  devtoolsVersion: string,
  changesetsConfigExists = false,
  bunPolicy: BunRuntimePolicy = REPOSITORY_RULE_METADATA.runtime.bun,
): Record<string, unknown> {
  if (manifest.name === '@ankhorage/devtools') return applyBunRuntimePolicy(manifest, bunPolicy);

  const scripts = migrateLegacyDevtoolsScripts(toRecord(manifest.scripts));
  const changesetsEnabled = isChangesetsEnabled(manifest, changesetsConfigExists);
  Object.assign(scripts, STANDARD_SCRIPTS);
  if (scripts.typecheck === undefined && typeof scripts['check-types'] === 'string') {
    scripts.typecheck = 'bun run check-types';
  }
  if (changesetsEnabled) {
    Object.assign(scripts, REPOSITORY_RULE_METADATA.changesets.packageScripts);
  }
  const devDependencies = Object.fromEntries(
    Object.entries(toRecord(manifest.devDependencies)).filter(
      ([name]) => !new Set<string>(DEVTOOLS_OWNED_DEV_DEPENDENCIES).has(name),
    ),
  );
  const dependencies = toRecord(manifest.dependencies);
  delete dependencies[REPOSITORY_RULE_METADATA.changesets.packageName];
  delete devDependencies[REPOSITORY_RULE_METADATA.changesets.packageName];

  applyDevtoolsDependencyPlacement(dependencies, devDependencies, devtoolsVersion);

  return applyBunRuntimePolicy(
    {
      ...manifest,
      ...normalizedDependencies(manifest, dependencies),
      devDependencies,
      scripts,
    },
    bunPolicy,
  );
}

/*** Apply a canonical capability catalog without replacing authored Ankh metadata. */
function applyManagedPackageCapabilities(
  manifest: Record<string, unknown>,
  capabilities: readonly unknown[],
): Record<string, unknown> {
  const ankh = toRecord(manifest.ankh);
  return { ...manifest, ankh: { ...ankh, capabilities } };
}

/*** Check whether the Devtools-owned package manifest fields match current policy. */
export function isManagedPackageContractCurrent(
  manifest: Record<string, unknown>,
  devtoolsVersion: string,
  changesetsConfigExists = false,
  bunPolicy: BunRuntimePolicy = REPOSITORY_RULE_METADATA.runtime.bun,
): boolean {
  if (!hasCurrentBunRuntimePolicy(manifest, bunPolicy)) {
    return false;
  }
  if (manifest.name === '@ankhorage/devtools') {
    return true;
  }

  const scripts = toRecord(manifest.scripts);
  const devDependencies = toRecord(manifest.devDependencies);
  const dependencies = toRecord(manifest.dependencies);
  const changesetsEnabled = isChangesetsEnabled(manifest, changesetsConfigExists);

  return (
    hasStandardScripts(scripts) &&
    (typeof scripts['check-types'] !== 'string' || typeof scripts.typecheck === 'string') &&
    DEVTOOLS_OWNED_DEV_DEPENDENCIES.every(
      (name) => new Map(Object.entries(devDependencies)).get(name) === undefined,
    ) &&
    dependencies[REPOSITORY_RULE_METADATA.changesets.packageName] === undefined &&
    devDependencies[REPOSITORY_RULE_METADATA.changesets.packageName] === undefined &&
    hasCurrentChangesetsScripts(scripts, changesetsEnabled) &&
    hasCurrentDevtoolsDependencyPlacement(dependencies, devDependencies, devtoolsVersion)
  );
}

/*** Check managed package policy and materialized capability metadata without writing files. */
async function isManagedPackageContractCurrentAsync(
  manifest: Record<string, unknown>,
  devtoolsVersion: string,
  changesetsConfigExists: boolean,
  targetDirectory: string,
  bunPolicy: BunRuntimePolicy,
): Promise<boolean> {
  const capabilities = await resolvePackageCapabilitiesAsync(targetDirectory, manifest);
  if (
    !isManagedPackageContractCurrent(manifest, devtoolsVersion, changesetsConfigExists, bunPolicy)
  ) {
    return false;
  }
  if (await Bun.file(resolve(targetDirectory, 'src/index.ts')).exists()) {
    if (!hasStandaloneTypeScriptScripts(manifest)) return false;
  }
  return (
    capabilities === undefined ||
    JSON.stringify(toRecord(manifest.ankh).capabilities) === JSON.stringify(capabilities)
  );
}

/*** Read the current Devtools package version used for consumer synchronization. */
export function readCurrentDevtoolsVersion(): string {
  const parsed = JSON.parse(
    readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
  ) as unknown;
  if (!isRecord(parsed) || typeof parsed.version !== 'string' || parsed.version.trim() === '') {
    throw new Error('Devtools package.json must define a non-empty version string.');
  }
  return parsed.version;
}

/*** Read one package manifest snapshot and Changesets applicability state. */
async function readPackageManifest(targetDirectory: string): Promise<PackageManifestSnapshot> {
  const manifest = await readPackageManifestAsync(targetDirectory);
  return {
    changesetsConfigExists: existsSync(resolve(targetDirectory, '.changeset/config.json')),
    exists: manifest !== undefined,
    manifest: manifest ?? {},
  };
}

/*** Place Devtools in development dependencies for every consuming repository. */
function applyDevtoolsDependencyPlacement(
  dependencies: Record<string, unknown>,
  devDependencies: Record<string, unknown>,
  devtoolsVersion: string,
): void {
  devDependencies['@ankhorage/devtools'] = `^${devtoolsVersion}`;
  delete dependencies['@ankhorage/devtools'];
}

/*** Check that Devtools is development-only at the current synchronized version. */
function hasCurrentDevtoolsDependencyPlacement(
  dependencies: Record<string, unknown>,
  devDependencies: Record<string, unknown>,
  devtoolsVersion: string,
): boolean {
  return (
    isCompatibleDevtoolsRange(devDependencies['@ankhorage/devtools'], devtoolsVersion) &&
    dependencies['@ankhorage/devtools'] === undefined
  );
}

/*** Preserve an existing dependencies object or omit a newly empty one. */
function normalizedDependencies(
  manifest: Record<string, unknown>,
  dependencies: Record<string, unknown>,
): Record<string, unknown> {
  return Object.keys(dependencies).length === 0 && manifest.dependencies === undefined
    ? {}
    : { dependencies };
}

/*** Check the canonical development-tool scripts. */
function hasStandardScripts(scripts: Record<string, unknown>): boolean {
  return (
    Object.keys(migrateLegacyDevtoolsScripts(scripts)).length === Object.keys(scripts).length &&
    Object.entries(STANDARD_SCRIPTS).every(
      ([name, command]) => new Map(Object.entries(scripts)).get(name) === command,
    )
  );
}

/*** Check Changesets scripts when the repository participates in Changesets. */
function hasCurrentChangesetsScripts(
  scripts: Record<string, unknown>,
  changesetsEnabled: boolean,
): boolean {
  return (
    !changesetsEnabled ||
    Object.entries(REPOSITORY_RULE_METADATA.changesets.packageScripts).every(
      ([name, command]) => new Map(Object.entries(scripts)).get(name) === command,
    )
  );
}

/*** Inspect consumer-owned Changesets configuration without writing or invoking the CLI. */
export async function inspectChangesetsConfigAsync(
  targetDirectory: string,
): Promise<ManagedFileStatus | undefined> {
  const { changesetsConfigExists, manifest } = await readPackageManifest(targetDirectory);
  if (!isChangesetsEnabled(manifest, changesetsConfigExists)) return undefined;
  return {
    relativePath: '.changeset/config.json',
    state: changesetsConfigExists ? 'current' : 'missing',
  };
}
function toRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? { ...value } : {};
}
/*** Narrow an unknown JSON-like value to a non-array record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
