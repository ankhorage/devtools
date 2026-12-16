import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';
import { isMissingPathError } from '@ankhorage/utility/node/fs';
import { isRecord } from '@ankhorage/utility/object';

import { resolveApmReleaseCommandAsync } from '../features/apm-release-validation/adapters/outbound/resolveApmReleaseCommandAsync.js';
import { resolveStructureReleaseCommandAsync } from '../features/structure-descriptor-generation/adapters/outbound/resolveStructureReleaseCommandAsync.js';
import { applyBunRuntimePolicy } from '../policy/applyBunRuntimePolicy.js';
import { resolveAtlasAuditPolicyAsync } from '../policy/resolveAtlasAuditPolicyAsync.js';
import { refreshAnkhorageBunResolutionsAsync } from '../tools/package/refreshAnkhorageBunResolutionsAsync.js';
import { readDoctorVersionFromManifest } from '../tools/workflows/readCurrentDoctorVersion.js';
import { renderRenovateWorkflowAsync } from '../tools/workflows/renderRenovateWorkflowAsync.js';
import {
  renderWorkflowAsync,
  type WorkflowPolicy,
} from '../tools/workflows/renderWorkflowAsync.js';

/*** Synchronize or validate Renovate-owned Devtools artifacts from Devtools-owned policy. */
export async function synchronizeRenovateOwnerAsync(
  operation: OwnerSyncOperation,
  targetDirectory: string,
  options: OwnerSyncOptions = {},
): Promise<void> {
  const target = resolve(targetDirectory);
  const definitions = await createManagedDefinitionsAsync(target);
  await assertDevtoolsTargetAsync(target);

  if (operation === 'sync') {
    await syncDefinitionsAsync(target, definitions);
    await (options.runLockfileAsync ?? runBunLockfileAsync)(operation, target);
  }

  const outdatedPaths = await getOutdatedPathsAsync(target, definitions);
  if (outdatedPaths.length > 0) {
    throw new Error(`Stale Devtools owner policy artifacts: ${outdatedPaths.join(', ')}`);
  }
}

type OwnerSyncOperation = 'status' | 'sync';

interface ManagedDefinition {
  readonly contents: string;
  readonly relativePath: string;
}

interface OwnerSyncOptions {
  readonly runLockfileAsync?: (
    operation: OwnerSyncOperation,
    targetDirectory: string,
  ) => Promise<void>;
}

/*** Assert that Renovate owner synchronization targets the Devtools repository. */
async function assertDevtoolsTargetAsync(targetDirectory: string): Promise<void> {
  const manifest = JSON.parse(
    await readFile(resolve(targetDirectory, 'package.json'), 'utf8'),
  ) as unknown;
  if (!isRecord(manifest) || manifest.name !== '@ankhorage/devtools') {
    throw new Error('The Renovate owner sync target must be @ankhorage/devtools.');
  }
}

/*** Build the owner-managed artifact definitions from released central policy. */
async function createManagedDefinitionsAsync(
  targetDirectory: string,
): Promise<readonly ManagedDefinition[]> {
  const manifest = JSON.parse(
    await readFile(resolve(targetDirectory, 'package.json'), 'utf8'),
  ) as unknown;
  if (!isRecord(manifest)) {
    throw new Error('Devtools package.json must contain a JSON object.');
  }

  const workflowPolicy = await createWorkflowPolicyAsync(targetDirectory, manifest);

  return [
    {
      contents: serializePackageManifest(applyBunRuntimePolicy(manifest)),
      relativePath: 'package.json',
    },
    {
      contents: await renderWorkflowAsync(
        new URL('../tools/workflows/files/ci.yml', import.meta.url),
        workflowPolicy,
      ),
      relativePath: '.github/workflows/ci.yml',
    },
    {
      contents: await readFile(
        new URL('../tools/workflows/files/ci-impact.ts', import.meta.url),
        'utf8',
      ),
      relativePath: '.github/scripts/ci-impact.ts',
    },
    {
      contents: await renderWorkflowAsync(
        new URL('../tools/workflows/files/release.yml', import.meta.url),
        workflowPolicy,
      ),
      relativePath: '.github/workflows/release.yml',
    },
    {
      contents: await renderRenovateWorkflowAsync(
        new URL('../tools/workflows/files/renovate.yml', import.meta.url),
        targetDirectory,
        workflowPolicy,
      ),
      relativePath: '.github/workflows/renovate.yml',
    },
  ];
}

/*** Build the self-hosted workflow policy from the target manifest, which is the owner of the Doctor pin being synchronized. */
async function createWorkflowPolicyAsync(
  targetDirectory: string,
  targetManifest: Record<string, unknown>,
): Promise<WorkflowPolicy> {
  return {
    apmReleaseCommand: await resolveApmReleaseCommandAsync(targetDirectory),
    atlasAudit: await resolveAtlasAuditPolicyAsync(targetDirectory),
    bunVersion: REPOSITORY_RULE_METADATA.runtime.bun.version,
    doctorVersion: readDoctorVersionFromManifest(targetManifest),
    nodeVersion: REPOSITORY_RULE_METADATA.runtime.node.setupVersion,
    structureReleaseCommand: await resolveStructureReleaseCommandAsync(targetDirectory),
  };
}

/*** Return owner-managed artifact paths whose current bytes differ from policy output. */
async function getOutdatedPathsAsync(
  targetDirectory: string,
  definitions: readonly ManagedDefinition[],
): Promise<string[]> {
  const results = await Promise.all(
    definitions.map(async ({ contents, relativePath }) => {
      const current = await readFile(resolve(targetDirectory, relativePath), 'utf8').catch(
        (error: unknown) => {
          if (error instanceof Error && isMissingPathError(error)) return null;
          throw error;
        },
      );
      return current === contents ? null : relativePath;
    }),
  );
  return results.filter((relativePath): relativePath is string => relativePath !== null);
}

/*** Synchronize the target Bun lock while refreshing every Ankhorage package within its declared range. */
async function runBunLockfileAsync(
  _operation: OwnerSyncOperation,
  targetDirectory: string,
): Promise<void> {
  await refreshAnkhorageBunResolutionsAsync(targetDirectory);
}

/*** Serialize a package manifest using repository formatting. */
function serializePackageManifest(manifest: Record<string, unknown>): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/*** Write changed owner-managed artifacts while preserving byte-identical files. */
async function syncDefinitionsAsync(
  targetDirectory: string,
  definitions: readonly ManagedDefinition[],
): Promise<void> {
  for (const { contents, relativePath } of definitions) {
    const targetPath = resolve(targetDirectory, relativePath);
    const current = await readFile(targetPath, 'utf8').catch((error: unknown) => {
      if (error instanceof Error && isMissingPathError(error)) return null;
      throw error;
    });
    if (current === contents) continue;
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, contents, 'utf8');
  }
}
