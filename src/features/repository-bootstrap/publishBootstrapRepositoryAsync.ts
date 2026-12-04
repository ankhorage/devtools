import { lstat, readdir } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import {
  publishInitialGitRepositoryAsync,
  reconcileGitHubRepositoryAsync,
} from '@ankhorage/repository/github';
import { isRecord } from '@ankhorage/utility/object';

const INITIAL_PUBLICATION_PATHS = [
  '.agents',
  '.changeset',
  '.github',
  '.vscode',
  '.gitignore',
  '.prettierrc.js',
  'AGENTS.md',
  'CHANGELOG.md',
  'LICENSE',
  'README.md',
  'bun.lock',
  'docs',
  'eslint.config.mjs',
  'eslint.local.config.mjs',
  'knip.config.ts',
  'package.json',
  'paradox.config.json',
  'prettier.local.config.js',
  'src',
  'tsconfig.build.json',
  'tsconfig.json',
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
}

/*** Natively publish only explicit, validated bootstrap files after an opt-in GitHub reconciliation. */
export async function publishBootstrapRepositoryAsync(
  input: PublishBootstrapRepositoryInput,
  dependencies: {
    readonly publishInitialGitRepositoryAsync?: typeof publishInitialGitRepositoryAsync;
    readonly reconcileGitHubRepositoryAsync?: typeof reconcileGitHubRepositoryAsync;
  } = {},
): Promise<void> {
  if (input.dryRun) return;
  if (!input.reconcileGitHub) return assertPublicationRequestsReconciliation(input);
  const repository = resolveRepository(input);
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
  if (input.visibility === undefined) {
    throw new Error('--publish-initial-git requires --github-visibility.');
  }
  const paths = await listInitialPublicationPathsAsync(input.target);
  const publish = dependencies.publishInitialGitRepositoryAsync ?? publishInitialGitRepositoryAsync;
  await publish({
    owner: repository.owner,
    name: repository.name,
    projectPath: input.target,
    branch: input.baseBranch,
    commitMessage: 'chore: initialize repository',
    paths,
  });
}

/*** Reject publication requests that omit the GitHub reconciliation required to establish origin. */
function assertPublicationRequestsReconciliation(input: PublishBootstrapRepositoryInput): void {
  if (input.publishInitialGit) {
    throw new Error('--publish-initial-git requires --reconcile-github.');
  }
}

/*** Resolve one optional explicit GitHub target without inventing repository identity. */
function resolveRepository(
  input: PublishBootstrapRepositoryInput,
): { readonly name: string; readonly owner: string } | undefined {
  const repository = input.repository ?? repositoryName(input.manifest.repository);
  if (repository === undefined) return undefined;
  const match = /^([^/]+)\/([^/]+)$/u.exec(repository);
  if (match === null) {
    throw new Error('Expected --repository in the form owner/name for GitHub reconciliation.');
  }
  return { owner: match[1], name: match[2] };
}

/*** Resolve the GitHub repository identity only from the standard authored manifest URL. */
function repositoryName(repository: unknown): string | undefined {
  if (!isRecord(repository) || typeof repository.url !== 'string') return undefined;
  const match = /^git\+https:\/\/github\.com\/([^/]+\/[^/]+)\.git$/u.exec(repository.url);
  return match?.[1];
}

/*** List only regular files beneath Devtools' explicit bootstrap locations. */
async function listInitialPublicationPathsAsync(target: string): Promise<readonly string[]> {
  const paths = await Promise.all(
    INITIAL_PUBLICATION_PATHS.map(async (path) => await listRegularFilesAsync(target, path)),
  );
  const files = paths.flat().sort((left, right) => left.localeCompare(right));
  if (files.length === 0)
    throw new Error('No validated bootstrap files are available for publication.');
  return files;
}

/*** Recursively list regular files without widening publication beyond one authorized root. */
async function listRegularFilesAsync(target: string, path: string): Promise<readonly string[]> {
  const absolutePath = resolve(target, path);
  try {
    const stats = await lstat(absolutePath);
    if (stats.isFile()) return [path];
    if (!stats.isDirectory()) return [];
    const entries = await readdir(absolutePath, { withFileTypes: true });
    const nested = await Promise.all(
      entries.map(async (entry) =>
        entry.isFile()
          ? [relative(target, join(absolutePath, entry.name))]
          : entry.isDirectory()
            ? await listRegularFilesAsync(target, join(path, entry.name))
            : [],
      ),
    );
    return nested.flat();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}
