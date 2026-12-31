import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';
import { compareSemanticVersions, parseSemanticVersion } from '@ankhorage/utility/semver';

export interface BunRuntimePolicy {
  readonly packageManager: string;
  readonly typesRange: string;
  readonly version: string;
}

/*** Resolve the repository-policy owner's validated candidate contract before publication. */
export async function resolveBunRuntimePolicyAsync(
  targetDirectory: string,
): Promise<BunRuntimePolicy> {
  const manifestPath = join(targetDirectory, 'package.json');
  const manifestText = await readFile(manifestPath, 'utf8').catch((error: unknown) => {
    if (isRecord(error) && error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (manifestText === undefined) return REPOSITORY_RULE_METADATA.runtime.bun;
  const manifest = JSON.parse(manifestText) as unknown;
  if (!isRecord(manifest) || manifest.name !== '@ankhorage/rules-repository') {
    return REPOSITORY_RULE_METADATA.runtime.bun;
  }

  const entrypoint = pathToFileURL(join(targetDirectory, 'src/index.ts')).href;
  const candidate = (await import(entrypoint)) as { REPOSITORY_RULE_METADATA?: unknown };
  const metadata = candidate.REPOSITORY_RULE_METADATA;
  const runtime = isRecord(metadata) ? metadata.runtime : undefined;
  const bun = isRecord(runtime) ? runtime.bun : undefined;
  if (!isValidOwnerContract(bun, manifest)) {
    throw new Error('Repository-policy owner Bun contract must match its package manifest.');
  }
  if (!isAtLeastPublishedFloor(bun)) {
    throw new Error('Repository-policy owner Bun contract cannot lower the published floor.');
  }
  return {
    packageManager: bun.packageManager,
    typesRange: bun.typesRange,
    version: bun.version,
  };
}

/*** Validate the owner's public Bun values against its own manifest. */
function isValidOwnerContract(
  bun: unknown,
  manifest: Record<string, unknown>,
): bun is Record<'packageManager' | 'typesRange' | 'version', string> {
  return (
    isRecord(bun) &&
    typeof bun.version === 'string' &&
    /^\d+\.\d+\.\d+$/u.test(bun.version) &&
    bun.packageManager === `bun@${bun.version}` &&
    typeof bun.typesRange === 'string' &&
    /^\^\d+\.\d+\.\d+$/u.test(bun.typesRange) &&
    manifest.packageManager === bun.packageManager &&
    isRecord(manifest.devDependencies) &&
    manifest.devDependencies['@types/bun'] === bun.typesRange
  );
}

/*** Retain the published Rules version as the lowest allowed owner candidate. */
function isAtLeastPublishedFloor(bun: BunRuntimePolicy): boolean {
  const publishedVersion = parseSemanticVersion(REPOSITORY_RULE_METADATA.runtime.bun.version);
  const candidateVersion = parseSemanticVersion(bun.version);
  const publishedTypes = parseSemanticVersion(
    REPOSITORY_RULE_METADATA.runtime.bun.typesRange.slice(1),
  );
  const candidateTypes = parseSemanticVersion(bun.typesRange.slice(1));
  return (
    publishedVersion !== null &&
    candidateVersion !== null &&
    publishedTypes !== null &&
    candidateTypes !== null &&
    compareSemanticVersions(candidateVersion, publishedVersion) >= 0 &&
    compareSemanticVersions(candidateTypes, publishedTypes) >= 0
  );
}

/*** Narrow an unknown value to a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
