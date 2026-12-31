import { access } from 'node:fs/promises';
import { join } from 'node:path';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import { resolveApmReleaseCommandAsync } from '../../features/apm-release-validation/adapters/outbound/resolveApmReleaseCommandAsync.js';
import type { ManagedFileDefinition } from '../../features/managed-files/managedFiles.js';
import { resolveStructureReleaseCommandAsync } from '../../features/structure-descriptor-generation/adapters/outbound/resolveStructureReleaseCommandAsync.js';
import { resolveAtlasAuditPolicyAsync } from '../../policy/resolveAtlasAuditPolicyAsync.js';
import { resolveBunRuntimePolicyAsync } from '../../policy/resolveBunRuntimePolicyAsync.js';

import { createCiImpactRunnerDefinition } from './createCiImpactRunnerDefinition.js';
import { readCurrentDoctorVersion } from './readCurrentDoctorVersion.js';
import {
  hasGitHubArtifactReleaseDescriptorAsync,
  readGitHubArtifactReleaseDescriptorAsync,
} from './readGitHubArtifactReleaseDescriptorAsync.js';
import { renderRenovateConfigAsync } from './renderRenovateConfigAsync.js';
import { renderRenovateWorkflowAsync } from './renderRenovateWorkflowAsync.js';
import { renderWorkflowAsync } from './renderWorkflowAsync.js';

const ciWorkflowDefinition = createWorkflowDefinition('.github/workflows/ci.yml', './files/ci.yml');
const RELEASE_WORKFLOW = createReleaseWorkflowDefinition();

export const workflowManagedFiles: readonly ManagedFileDefinition[] = [
  ciWorkflowDefinition,
  RELEASE_WORKFLOW,
  createRenovateWorkflowDefinition(),
  createCiImpactRunnerDefinition(ciWorkflowDefinition),
  {
    relativePath: 'renovate.json5',
    render: renderRenovateConfigAsync,
  },
];

export const releaseWorkflowForBootstrap = workflowManagedFiles.map((definition) =>
  definition === RELEASE_WORKFLOW ? { ...definition, isApplicable: () => true } : definition,
);

/*** Create a managed workflow definition rendered from current shared runtime policies. */
function createWorkflowDefinition(relativePath: string, sourcePath: string): ManagedFileDefinition {
  const sourceUrl = new URL(sourcePath, import.meta.url);
  return {
    relativePath,
    render: async (targetDirectory) =>
      await renderWorkflowAsync(sourceUrl, {
        apmReleaseCommand: await resolveApmReleaseCommandAsync(targetDirectory),
        atlasAudit: await resolveAtlasAuditPolicyAsync(targetDirectory),
        bunVersion: (await resolveBunRuntimePolicyAsync(targetDirectory)).version,
        doctorVersion: readCurrentDoctorVersion(),
        nodeVersion: REPOSITORY_RULE_METADATA.runtime.node.setupVersion,
        structureReleaseCommand: await resolveStructureReleaseCommandAsync(targetDirectory),
      }),
  };
}

/*** Render the legacy npm lane unchanged unless a repository explicitly opts into artifact-only release. */
function createReleaseWorkflowDefinition(): ManagedFileDefinition {
  return {
    isApplicable: async (targetDirectory) =>
      (await hasGitHubArtifactReleaseDescriptorAsync(targetDirectory)) ||
      (await hasChangesetsConfigAsync(targetDirectory)),
    relativePath: '.github/workflows/release.yml',
    render: async (targetDirectory) => {
      const artifactRelease = await readGitHubArtifactReleaseDescriptorAsync(targetDirectory);
      return await renderWorkflowAsync(
        new URL(
          artifactRelease === undefined ? './files/release.yml' : './files/release-artifact.yml',
          import.meta.url,
        ),
        {
          apmReleaseCommand: await resolveApmReleaseCommandAsync(targetDirectory),
          atlasAudit: await resolveAtlasAuditPolicyAsync(targetDirectory),
          bunVersion: (await resolveBunRuntimePolicyAsync(targetDirectory)).version,
          doctorVersion: readCurrentDoctorVersion(),
          nodeVersion: REPOSITORY_RULE_METADATA.runtime.node.setupVersion,
          structureReleaseCommand: await resolveStructureReleaseCommandAsync(targetDirectory),
        },
      );
    },
  };
}

/*** Check the established Changesets opt-in without treating any read failure as absence. */
async function hasChangesetsConfigAsync(targetDirectory: string): Promise<boolean> {
  try {
    await access(join(targetDirectory, '.changeset/config.json'));
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

/*** Creates the managed workflow whose immutable digest remains Renovate-owned. */
function createRenovateWorkflowDefinition(): ManagedFileDefinition {
  const sourceUrl = new URL('./files/renovate.yml', import.meta.url);
  return {
    relativePath: '.github/workflows/renovate.yml',
    render: async (targetDirectory) =>
      await renderRenovateWorkflowAsync(sourceUrl, targetDirectory, {
        apmReleaseCommand: await resolveApmReleaseCommandAsync(targetDirectory),
        bunVersion: (await resolveBunRuntimePolicyAsync(targetDirectory)).version,
        doctorVersion: readCurrentDoctorVersion(),
        nodeVersion: REPOSITORY_RULE_METADATA.runtime.node.setupVersion,
        structureReleaseCommand: await resolveStructureReleaseCommandAsync(targetDirectory),
      }),
  };
}
