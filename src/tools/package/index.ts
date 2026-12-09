/***
 * Synchronize the consumer `package.json` contract owned by `@ankhorage/devtools`.
 *
 * Package synchronization is merge-aware. It installs the current `@ankhorage/devtools` version
 * as a development dependency for every consumer, including `@ankhorage/ankh`. Individually
 * installed toolchain packages that devtools now owns are removed, and the canonical `lint`,
 * `lint:fix`, `format`, `format:check`, and `knip:check` scripts are written.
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
import { assertToolchainVersions } from './assertToolchainVersions.js';
import { isCompatibleDevtoolsRange } from './isCompatibleDevtoolsRange.js';
import { isPublicPublishingPackage } from './isPublicPublishingPackage.js';
import { readPackageManifestAsync } from './readPackageManifestAsync.js';
import { resolvePackageCapabilitiesAsync } from './resolvePackageCapabilitiesAsync.js';
import {
  applyStandaloneTypeScriptScripts,
  hasStandaloneTypeScriptScripts,
} from './standaloneTypeScriptScripts.js';

const PACKAGE_PATH = 'package.json';

const STANDARD_SCRIPTS = {
  lint: 'ankhorage-eslint . --max-warnings=0',
  'lint:fix': 'ankhorage-eslint . --fix --max-warnings=0',
  format: 'ankhorage-prettier --write .',
  'format:check': 'ankhorage-prettier --check .',
  'knip:check': 'ankhorage-knip',
} as const;

const DEVTOOLS_OWNED_DEV_DEPENDENCIES = [
  '@eslint/js',
  'eslint',
  'eslint-config-prettier',
  'eslint-plugin-import',
  'eslint-plugin-prettier',
  'eslint-plugin-react',
  'eslint-plugin-react-hooks',
  'eslint-plugin-react-native',
  'eslint-plugin-security',
  'eslint-plugin-simple-import-sort',
  'eslint-plugin-unused-imports',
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
  assertToolchainVersions(snapshot.manifest, devtoolsVersion);
  if (
    snapshot.exists &&
    (await isManagedPackageContractCurrentAsync(
      snapshot.manifest,
      devtoolsVersion,
      snapshot.changesetsConfigExists,
      targetDirectory,
    ))
  ) {
    return { relativePath: PACKAGE_PATH, action: 'unchanged' };
  }

  if (options.dryRun) {
    return {
      relativePath: PACKAGE_PATH,
      action: snapshot.exists ? 'would-update' : 'would-create',
    };
  }

  let updatedManifest = applyManagedPackageContract(
    snapshot.manifest,
    devtoolsVersion,
    snapshot.changesetsConfigExists,
  );
  if (await Bun.file(resolve(targetDirectory, 'src/index.ts')).exists()) {
    updatedManifest = applyStandaloneTypeScriptScripts(updatedManifest);
  }
  const capabilities = await resolvePackageCapabilitiesAsync(targetDirectory, snapshot.manifest);
  if (capabilities !== undefined) {
    updatedManifest = applyManagedPackageCapabilities(updatedManifest, capabilities);
  }
  await writeFile(
    resolve(targetDirectory, PACKAGE_PATH),
    serializePackageManifest(updatedManifest),
    'utf8',
  );
  return {
    relativePath: PACKAGE_PATH,
    action: snapshot.exists ? 'updated' : 'created',
  };
}

/*** Apply the Devtools-owned package scripts, dependencies, and Bun runtime policy. */
export function applyManagedPackageContract(
  manifest: Record<string, unknown>,
  devtoolsVersion: string,
  changesetsConfigExists = false,
): Record<string, unknown> {
  if (manifest.name === '@ankhorage/devtools') {
    return applyBunRuntimePolicy(manifest);
  }

  const scripts = { ...toRecord(manifest.scripts) };
  const changesetsEnabled = isChangesetsEnabled(manifest, changesetsConfigExists);
  delete scripts.knip;
  Object.assign(scripts, STANDARD_SCRIPTS);
  if (scripts.typecheck === undefined && typeof scripts['check-types'] === 'string') {
    scripts.typecheck = 'bun run check-types';
  }
  if (changesetsEnabled) {
    Object.assign(scripts, REPOSITORY_RULE_METADATA.changesets.packageScripts);
  }
  const devDependencies = removeOwnedDependencies(toRecord(manifest.devDependencies));
  const dependencies = toRecord(manifest.dependencies);
  delete dependencies[REPOSITORY_RULE_METADATA.changesets.packageName];
  delete devDependencies[REPOSITORY_RULE_METADATA.changesets.packageName];

  applyDevtoolsDependencyPlacement(dependencies, devDependencies, devtoolsVersion);

  return applyBunRuntimePolicy({
    ...manifest,
    ...normalizedDependencies(manifest, dependencies),
    scripts,
    devDependencies,
  });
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
): boolean {
  if (!hasCurrentBunRuntimePolicy(manifest)) {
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
): Promise<boolean> {
  const capabilities = await resolvePackageCapabilitiesAsync(targetDirectory, manifest);
  if (!isManagedPackageContractCurrent(manifest, devtoolsVersion, changesetsConfigExists)) {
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

/*** Check the Bun package manager and Bun type dependency contract. */
function hasCurrentBunRuntimePolicy(manifest: Record<string, unknown>): boolean {
  const devDependencies = toRecord(manifest.devDependencies);
  return (
    manifest.packageManager === REPOSITORY_RULE_METADATA.runtime.bun.packageManager &&
    devDependencies['@types/bun'] === REPOSITORY_RULE_METADATA.runtime.bun.typesRange
  );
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

/*** Remove direct development dependencies owned by the Devtools package. */
function removeOwnedDependencies(
  devDependencies: Record<string, unknown>,
): Record<string, unknown> {
  const owned = new Set<string>(DEVTOOLS_OWNED_DEV_DEPENDENCIES);
  return Object.fromEntries(Object.entries(devDependencies).filter(([name]) => !owned.has(name)));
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
    scripts.knip === undefined &&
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

/*** Determine whether the repository participates in Changesets synchronization. */
function isChangesetsEnabled(
  manifest: Record<string, unknown>,
  changesetsConfigExists: boolean,
): boolean {
  const scripts = toRecord(manifest.scripts);
  return (
    changesetsConfigExists ||
    isPublicPublishingPackage(manifest) ||
    Object.keys(REPOSITORY_RULE_METADATA.changesets.packageScripts).some(
      (scriptName) => new Map(Object.entries(scripts)).get(scriptName) !== undefined,
    )
  );
}

/*** Inspect consumer-owned Changesets configuration without writing or invoking the CLI. */
export async function inspectChangesetsConfigAsync(
  targetDirectory: string,
): Promise<ManagedFileStatus | undefined> {
  const { manifest, changesetsConfigExists } = await readPackageManifest(targetDirectory);
  if (!isChangesetsEnabled(manifest, changesetsConfigExists)) return undefined;
  return {
    relativePath: '.changeset/config.json',
    state: changesetsConfigExists ? 'current' : 'missing',
  };
}
function serializePackageManifest(manifest: Record<string, unknown>): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
function toRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? { ...value } : {};
}
/*** Narrow an unknown JSON-like value to a non-array record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
