import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  publishInitialGitRepositoryAsync,
  reconcileGitHubRepositoryAsync,
} from '@ankhorage/repository/github';
import { isRecord } from '@ankhorage/utility/object';

import { agentsManagedFiles } from '../../tools/agents/index.js';
import { eslintManagedFiles } from '../../tools/eslint/managed.js';
import { gitignoreManagedFiles } from '../../tools/gitignore/index.js';
import { getKnipManagedFiles } from '../../tools/knip/managed.js';
import { readCurrentDevtoolsVersion } from '../../tools/package/index.js';
import { prettierManagedFiles } from '../../tools/prettier/managed.js';
import { inspectManagedSkills } from '../../tools/skills/managed.js';
import { vscodeManagedFiles } from '../../tools/vscode/index.js';
import { releaseWorkflowForBootstrap } from '../../tools/workflows/index.js';
import { resolveBuildTargetManagedFilesAsync } from '../build-targets/application/resolveBuildTargetManagedFilesAsync.js';

import { bootstrapFiles } from './bootstrapFiles.js';

const GENERATED_BOOTSTRAP_ARTIFACTS = [
  '.changeset/README.md',
  '.changeset/config.json',
  'LICENSE',
  'README.md',
  'bun.lock',
  'docs/components.md',
  'docs/exports.json',
  'docs/exports.md',
  'docs/index.html',
  'docs/paradox.json',
  'package.json',
  'src/metadata/repository.json',
] as const;

interface PublishBootstrapRepositoryInput {
  readonly baseBranch: string;
  readonly dryRun: boolean;
  readonly manifest: Record<string, unknown>;
  readonly publishInitialGit: boolean;
  readonly reconcileGitHub: boolean;
  readonly repository: string | undefined;
  readonly target: string;
  readonly visibility: 'private' | 'public' | undefined;
  readonly ownerGeneratedFiles?: readonly string[];
}

/*** Natively publish exact validated bootstrap artifacts after an opt-in GitHub reconciliation. */
export async function publishBootstrapRepositoryAsync(
  input: PublishBootstrapRepositoryInput,
  dependencies: {
    readonly publishInitialGitRepositoryAsync?: typeof publishInitialGitRepositoryAsync;
    readonly reconcileGitHubRepositoryAsync?: typeof reconcileGitHubRepositoryAsync;
  } = {},
): Promise<void> {
  if (input.dryRun) return;
  const repository = assertPublicationAuthorization(input);
  if (repository === undefined) return;
  const reconcile = dependencies.reconcileGitHubRepositoryAsync ?? reconcileGitHubRepositoryAsync;
  await reconcile({
    description:
      typeof input.manifest.description === 'string' ? input.manifest.description : undefined,
    homepage: typeof input.manifest.homepage === 'string' ? input.manifest.homepage : undefined,
    name: repository.name,
    owner: repository.owner,
    projectPath: input.target,
    ...(input.visibility === undefined ? {} : { visibility: input.visibility }),
  });
  if (!input.publishInitialGit) return;
  const paths = await listInitialPublicationPathsAsync(input.target, input.ownerGeneratedFiles);
  const publish = dependencies.publishInitialGitRepositoryAsync ?? publishInitialGitRepositoryAsync;
  await publish({
    branch: input.baseBranch,
    commitMessage: 'chore: initialize repository',
    name: repository.name,
    owner: repository.owner,
    paths,
    projectPath: input.target,
  });
}

/*** Validate all requested GitHub mutations before invoking either GitHub operation. */
function assertPublicationAuthorization(
  input: PublishBootstrapRepositoryInput,
): undefined | { readonly name: string; readonly owner: string } {
  if (!input.reconcileGitHub) {
    if (input.publishInitialGit) {
      throw new Error('--publish-initial-git requires --reconcile-github.');
    }
    return undefined;
  }
  const repository = resolveRepository(input);
  if (repository === undefined) {
    throw new Error('--reconcile-github requires a GitHub repository identity.');
  }
  if (input.publishInitialGit && input.visibility === undefined) {
    throw new Error('--publish-initial-git requires --github-visibility.');
  }
  return repository;
}

/*** Resolve one optional explicit GitHub target without inventing repository identity. */
function resolveRepository(
  input: PublishBootstrapRepositoryInput,
): undefined | { readonly name: string; readonly owner: string } {
  const repository = input.repository ?? repositoryName(input.manifest.repository);
  if (repository === undefined) return undefined;
  const match = /^([^/]+)\/([^/]+)$/u.exec(repository);
  if (match === null) {
    throw new Error('Expected --repository in the form owner/name for GitHub reconciliation.');
  }
  return { name: match[2], owner: match[1] };
}

/*** Resolve the GitHub repository identity only from the standard authored manifest URL. */
function repositoryName(repository: unknown): string | undefined {
  if (!isRecord(repository) || typeof repository.url !== 'string') return undefined;
  const match = /^git\+https:\/\/github\.com\/([^/]+\/[^/]+)\.git$/u.exec(repository.url);
  return match?.[1];
}

/*** List exact managed files and known artifacts written by completed bootstrap validation. */
async function listInitialPublicationPathsAsync(
  target: string,
  ownerGeneratedFiles: readonly string[] = [],
): Promise<readonly string[]> {
  const managedDefinitions = [
    ...bootstrapFiles,
    ...agentsManagedFiles,
    ...eslintManagedFiles,
    ...gitignoreManagedFiles,
    ...getKnipManagedFiles(true),
    ...prettierManagedFiles,
    ...releaseWorkflowForBootstrap,
    ...vscodeManagedFiles,
    ...(await resolveBuildTargetManagedFilesAsync(target)),
  ];
  const managedSkills = await inspectManagedSkills(target, readCurrentDevtoolsVersion());
  const candidates = new Set([
    ...GENERATED_BOOTSTRAP_ARTIFACTS,
    ...ownerGeneratedFiles,
    ...managedDefinitions.map((definition) => definition.relativePath),
    ...managedSkills
      .filter((status) => status.state === 'current')
      .map((status) => status.relativePath),
  ]);
  const files = (
    await Promise.all(
      [...candidates].map(async (path) =>
        (await isRegularFileAsync(target, path)) ? path : undefined,
      ),
    )
  )
    .filter((path): path is string => path !== undefined)
    .sort((left, right) => left.localeCompare(right));
  if (files.length === 0)
    throw new Error('No validated bootstrap files are available for publication.');
  return files;
}

/*** Accept one exact regular file without recursively authorizing a directory or symbolic link. */
async function isRegularFileAsync(target: string, path: string): Promise<boolean> {
  try {
    return (await lstat(resolve(target, path))).isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}
