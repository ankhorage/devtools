import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import { publishBootstrapRepositoryAsync } from './publishBootstrapRepositoryAsync.js';

const temporaryDirectories: string[] = [];

test('requires explicit GitHub reconciliation before initial publication', async () => {
  const target = await createTargetAsync();

  const error = await publishBootstrapRepositoryAsync({
    baseBranch: 'main',
    dryRun: false,
    manifest: manifest(),
    publishInitialGit: true,
    reconcileGitHub: false,
    repository: undefined,
    target,
    visibility: 'public',
  }).catch((error: unknown) => error);

  expect(error).toHaveProperty('message', '--publish-initial-git requires --reconcile-github.');
});

test('keeps dry runs and ordinary bootstrap initialization free of GitHub publication', async () => {
  const target = await createTargetAsync();
  let publications = 0;
  const publish = () => {
    publications += 1;
    return Promise.resolve({
      branch: 'main',
      commitSha: 'a'.repeat(40),
      repository: {
        name: 'example',
        owner: 'ankhorage',
        url: 'https://github.com/ankhorage/example',
      },
      status: 'published' as const,
    });
  };

  await publishBootstrapRepositoryAsync(
    {
      baseBranch: 'main',
      dryRun: true,
      manifest: manifest(),
      publishInitialGit: true,
      reconcileGitHub: true,
      repository: undefined,
      target,
      visibility: 'public',
    },
    { publishInitialGitRepositoryAsync: publish },
  );
  await publishBootstrapRepositoryAsync(
    {
      baseBranch: 'main',
      dryRun: false,
      manifest: manifest(),
      publishInitialGit: false,
      reconcileGitHub: false,
      repository: undefined,
      target,
      visibility: 'public',
    },
    { publishInitialGitRepositoryAsync: publish },
  );
  expect(publications).toBe(0);
});

test('validates publication authorization before GitHub reconciliation', async () => {
  const target = await createTargetAsync();
  let reconciliations = 0;

  const error = await publishBootstrapRepositoryAsync(
    {
      baseBranch: 'main',
      dryRun: false,
      manifest: manifest(),
      publishInitialGit: true,
      reconcileGitHub: true,
      repository: undefined,
      target,
      visibility: undefined,
    },
    {
      reconcileGitHubRepositoryAsync: () => {
        reconciliations += 1;
        return Promise.resolve(reconcileInitialRepositoryAsync());
      },
    },
  ).catch((error: unknown) => error);

  expect(error).toHaveProperty('message', '--publish-initial-git requires --github-visibility.');
  expect(reconciliations).toBe(0);
});

test('publishes only the explicit validated bootstrap allowlist', async () => {
  const target = await createTargetAsync();
  await mkdir(join(target, '.changeset'), { recursive: true });
  await mkdir(join(target, 'docs'), { recursive: true });
  await writeFile(join(target, '.changeset', 'config.json'), '{}\n');
  await writeFile(join(target, '.prettierignore'), 'dist\n');
  await writeFile(join(target, 'renovate.json5'), '{}\n');
  await writeFile(join(target, 'LICENSE'), 'Copyright Example\n');
  await writeFile(join(target, 'docs', 'index.html'), '<!doctype html>\n');
  await writeFile(join(target, '.env'), 'secret\n');
  await writeFile(join(target, 'src', 'unrelated.ts'), 'export const secret = true;\n');
  await mkdir(join(target, 'src', 'app'), { recursive: true });
  await writeFile(join(target, 'src', 'app', 'index.tsx'), 'export default null;\n');
  let request: unknown;

  await publishBootstrapRepositoryAsync(
    {
      baseBranch: 'main',
      dryRun: false,
      manifest: manifest(),
      ownerGeneratedFiles: ['src/app/index.tsx'],
      publishInitialGit: true,
      reconcileGitHub: true,
      repository: undefined,
      target,
      visibility: 'public',
    },
    {
      reconcileGitHubRepositoryAsync: reconcileInitialRepositoryAsync,
      publishInitialGitRepositoryAsync: createPublisher((input) => (request = input)),
    },
  );

  expect(request).toEqual({
    branch: 'main',
    commitMessage: 'chore: initialize repository',
    name: 'example',
    owner: 'ankhorage',
    paths: [
      '.changeset/config.json',
      '.prettierignore',
      'docs/index.html',
      'LICENSE',
      'renovate.json5',
      'src/app/index.tsx',
      'src/index.ts',
    ],
    projectPath: target,
  });
});

function createPublisher(store: (input: unknown) => void) {
  return (input: { readonly branch: string; readonly name: string; readonly owner: string }) => {
    store(input);
    return Promise.resolve({
      branch: input.branch,
      commitSha: 'a'.repeat(40),
      repository: {
        name: input.name,
        owner: input.owner,
        url: 'https://github.com/ankhorage/example',
      },
      status: 'published' as const,
    });
  };
}

async function createTargetAsync(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-initial-publication-');
  temporaryDirectories.push(target);
  await mkdir(join(target, 'src'), { recursive: true });
  await writeFile(join(target, 'src', 'index.ts'), 'export {};\n');
  return target;
}

function manifest(): Record<string, unknown> {
  return { repository: { url: 'git+https://github.com/ankhorage/example.git' } };
}

function reconcileInitialRepositoryAsync() {
  return Promise.resolve({
    initializedLocalGit: true,
    repository: {
      defaultBranch: 'main',
      name: 'example',
      owner: 'ankhorage',
      url: 'https://github.com/ankhorage/example',
    },
    status: 'reconciled' as const,
  });
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(async (path) => rm(path, { recursive: true })),
  );
});
