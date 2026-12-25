import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { workflowManagedFiles } from './index.js';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map(async (directory) => await rm(directory, { force: true, recursive: true })),
  );
});

test.each(['lightweight', 'annotated', 'nested'] as const)(
  'finalizes an existing %s tag that resolves to the release commit without rewriting it',
  async (tagKind) => {
    const fixture = await createFixtureAsync();
    createExistingTag(fixture, tagKind, fixture.releaseSha);
    const before = git(fixture.remote, ['show-ref', '--hash', 'refs/tags/v1.0.0']).trim();

    runFinalization(fixture, await extractFinalizationScript());

    expect(git(fixture.remote, ['show-ref', '--hash', 'refs/tags/v1.0.0']).trim()).toBe(before);
    expect(git(fixture.remote, ['rev-parse', 'refs/tags/v1.0.0^{commit}']).trim()).toBe(
      fixture.releaseSha,
    );
  },
);

test('creates a missing release tag at the exact release commit', async () => {
  const fixture = await createFixtureAsync();

  runFinalization(fixture, await extractFinalizationScript());

  expect(git(fixture.remote, ['rev-parse', 'refs/tags/v1.0.0^{commit}']).trim()).toBe(
    fixture.releaseSha,
  );
});

test.each(['different-commit', 'non-commit-target', 'remote-lookup-failure'] as const)(
  'fails closed for an existing tag with %s',
  async (mode) => {
    const fixture = await createFixtureAsync();
    await arrangeFailureAsync(fixture, mode);

    const script = await extractFinalizationScript();
    expect(() => runFinalization(fixture, script)).toThrow();

    if (mode === 'remote-lookup-failure') {
      expect(() => git(fixture.remote, ['show-ref', '--verify', 'refs/tags/v1.0.0'])).toThrow();
      return;
    }
    expect(git(fixture.remote, ['show-ref', '--verify', 'refs/tags/v1.0.0'])).toContain(
      'refs/tags/v1.0.0',
    );
  },
);

test.each(['existing-release', 'missing-release', 'concurrent-release-creation'] as const)(
  'accepts a %s only after it resolves to the release commit',
  async (releaseMode) => {
    const fixture = await createFixtureAsync();

    runFinalization(fixture, await extractFinalizationScript(), releaseMode);
  },
);

test.each([
  'release-lookup-failure',
  'release-create-failure',
  'concurrent-release-mismatch',
] as const)('fails closed for %s', async (releaseMode) => {
  const fixture = await createFixtureAsync();
  const script = await extractFinalizationScript();

  expect(() => runFinalization(fixture, script, releaseMode)).toThrow();
});

test('accepts a historical branch target proven by the tag and npm gitHead', async () => {
  const fixture = await createFixtureAsync();
  createExistingTag(fixture, 'annotated', fixture.releaseSha);
  const tagBefore = git(fixture.remote, ['show-ref', '--hash', 'refs/tags/v1.0.0']);
  await advanceMainAsync(fixture);

  runFinalization(fixture, await extractFinalizationScript(), 'branch-target');

  expect(git(fixture.remote, ['show-ref', '--hash', 'refs/tags/v1.0.0'])).toBe(tagBefore);
});

test.each([
  'missing-git-head',
  'different-git-head',
  'registry-lookup-failure',
  'branch-without-release-commit',
  'different-tag',
] as const)('fails closed for a branch target with %s', async (mode) => {
  const fixture = await createFixtureAsync();
  if (mode === 'different-tag') {
    await advanceMainAsync(fixture);
    createExistingTag(fixture, 'annotated', 'HEAD');
  } else {
    createExistingTag(fixture, 'annotated', fixture.releaseSha);
  }
  if (mode === 'branch-without-release-commit') {
    const tree = git(fixture.directory, ['rev-parse', 'HEAD^{tree}']).trim();
    const unrelated = git(fixture.directory, ['commit-tree', tree, '-m', 'unrelated']).trim();
    git(fixture.directory, ['push', '--force', 'origin', `${unrelated}:refs/heads/main`]);
  }
  const script = await extractFinalizationScript();

  expect(() => runFinalization(fixture, script, 'branch-target', mode)).toThrow();
});

/*** Moves the fixture's main branch past the release commit. */
async function advanceMainAsync(
  fixture: Awaited<ReturnType<typeof createFixtureAsync>>,
): Promise<void> {
  await writeFile(join(fixture.directory, 'later'), 'later\n');
  git(fixture.directory, ['add', '.']);
  git(fixture.directory, ['commit', '-m', 'feat: later']);
  git(fixture.directory, ['push', 'origin', 'HEAD:main']);
}

/*** Creates a local Git repository and bare origin for one release-finalization test. */
async function createFixtureAsync(): Promise<{
  readonly bin: string;
  readonly directory: string;
  readonly releaseSha: string;
  readonly remote: string;
}> {
  const directory = await mkdtemp('/tmp/devtools-release-tag-finalization-');
  const remote = await mkdtemp('/tmp/devtools-release-tag-origin-');
  const bin = await mkdtemp('/tmp/devtools-release-tag-bin-');
  directories.push(directory, remote, bin);
  await writeFile(join(directory, 'package.json'), '{"name":"fixture","version":"1.0.0"}\n');
  git(directory, ['init', '--initial-branch=main']);
  git(directory, ['config', 'user.name', 'fixture']);
  git(directory, ['config', 'user.email', 'fixture@example.test']);
  git(directory, ['add', '.']);
  git(directory, ['commit', '-m', 'feat: fixture']);
  const releaseSha = git(directory, ['rev-parse', 'HEAD']).trim();
  git(remote, ['init', '--bare']);
  git(directory, ['remote', 'add', 'origin', remote]);
  git(directory, ['push', 'origin', 'HEAD:main']);
  await writeFile(join(bin, 'gh'), createGitHubCliFixtureScript());
  await chmod(join(bin, 'gh'), 0o755);
  await writeFile(join(bin, 'npm'), createNpmFixtureScript());
  await chmod(join(bin, 'npm'), 0o755);
  return { bin, directory, releaseSha, remote };
}

/*** Creates the fake GitHub CLI behavior required by release-finalization tests. */
function createGitHubCliFixtureScript(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
if [ "$1" = api ]; then
  if [ "$GH_RELEASE_MODE" = release-lookup-failure ]; then
    echo 'HTTP 401: Bad credentials' >&2
    exit 1
  fi
  if [ "$GH_RELEASE_MODE" = missing-release ] && [ ! -f "$GH_STATE/release-created" ]; then
    echo 'HTTP 404: Not Found' >&2
    exit 1
  fi
  if [ "$GH_RELEASE_MODE" = concurrent-release-creation ] && [ ! -f "$GH_STATE/release-created" ]; then
    echo 'HTTP 404: Not Found' >&2
    exit 1
  fi
  if [ "$GH_RELEASE_MODE" = concurrent-release-mismatch ] && [ ! -f "$GH_STATE/release-created" ]; then
    echo 'HTTP 404: Not Found' >&2
    exit 1
  fi
  if [ "$GH_RELEASE_MODE" = release-create-failure ] && [ ! -f "$GH_STATE/release-created" ]; then
    echo 'gh: Not Found (HTTP 404)' >&2
    exit 1
  fi
  if [[ "$*" == *.target_commitish ]]; then
    [ "$GH_RELEASE_MODE" != branch-target ] || { echo main; exit; }
    if [ "$GH_RELEASE_MODE" = concurrent-release-mismatch ]; then
      echo "$(git rev-parse HEAD^ 2>/dev/null || echo deadbeef)"
    else
      echo "$RELEASE_SHA"
    fi
    exit 0
  fi
  echo '{}'; exit 0
fi
if [ "$1" = release ] && [ "$2" = create ]; then
  if [ "$GH_RELEASE_MODE" = release-create-failure ]; then
    echo 'HTTP 401: Bad credentials' >&2
    exit 1
  fi
  if [ "$GH_RELEASE_MODE" = concurrent-release-creation ] || [ "$GH_RELEASE_MODE" = concurrent-release-mismatch ]; then
    touch "$GH_STATE/release-created"
    echo 'HTTP 422: Validation Failed' >&2
    exit 1
  fi
  touch "$GH_STATE/release-created"
  exit 0
fi
exit 0
`;
}

/*** Creates the fake npm registry lookup for the published release commit. */
function createNpmFixtureScript(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
[ "$*" = 'view fixture@1.0.0 gitHead' ]
case "$NPM_MODE" in
  missing-git-head) ;;
  different-git-head) echo 0000000000000000000000000000000000000000 ;;
  registry-lookup-failure) exit 1 ;;
  *) echo "$RELEASE_SHA" ;;
esac
`;
}

/*** Publishes one existing tag shape to the fixture origin. */
function createExistingTag(
  fixture: Awaited<ReturnType<typeof createFixtureAsync>>,
  kind: 'annotated' | 'lightweight' | 'nested',
  target: string,
): void {
  if (kind === 'lightweight') {
    git(fixture.directory, ['tag', 'v1.0.0', target]);
  } else if (kind === 'annotated') {
    git(fixture.directory, ['tag', '-a', 'v1.0.0', '-m', 'fixture tag', target]);
  } else {
    git(fixture.directory, ['tag', '-a', 'v1.0.0-inner', '-m', 'inner fixture tag', target]);
    git(fixture.directory, ['tag', '-a', 'v1.0.0', '-m', 'outer fixture tag', 'v1.0.0-inner']);
  }
  git(fixture.directory, ['push', 'origin', 'refs/tags/v1.0.0']);
}

/*** Creates the remote state that must prevent tag creation or release finalization. */
async function arrangeFailureAsync(
  fixture: Awaited<ReturnType<typeof createFixtureAsync>>,
  mode: 'different-commit' | 'non-commit-target' | 'remote-lookup-failure',
): Promise<void> {
  if (mode === 'remote-lookup-failure') {
    git(fixture.directory, [
      'remote',
      'set-url',
      'origin',
      join(fixture.directory, 'missing-origin'),
    ]);
    return;
  }
  if (mode === 'different-commit') {
    await writeFile(join(fixture.directory, 'different-commit'), 'different\n');
    git(fixture.directory, ['add', '.']);
    git(fixture.directory, ['commit', '-m', 'feat: different']);
    createExistingTag(fixture, 'lightweight', 'HEAD');
    return;
  }
  const tree = git(fixture.directory, ['write-tree']).trim();
  git(fixture.directory, ['tag', '-a', 'v1.0.0', '-m', 'tree target', tree]);
  git(fixture.directory, ['push', 'origin', 'refs/tags/v1.0.0']);
}

/*** Executes the literal managed finalization block with a real Git remote. */
function runFinalization(
  fixture: Awaited<ReturnType<typeof createFixtureAsync>>,
  script: string,
  releaseMode = 'missing-release',
  npmMode = 'published',
): void {
  execFileSync('bash', ['-e', '-c', script], {
    cwd: fixture.directory,
    encoding: 'utf8',
    env: {
      ...process.env,
      GH_RELEASE_MODE: releaseMode,
      GH_STATE: fixture.bin,
      GH_TOKEN: 'fixture-token',
      GITHUB_REPOSITORY: 'fixture/repository',
      NPM_MODE: npmMode,
      PATH: `${fixture.bin}:${process.env.PATH}`,
      PUBLISHED_PACKAGE_NAME: 'fixture',
      PUBLISHED_PACKAGE_VERSION: '1.0.0',
      RELEASE_SHA: fixture.releaseSha,
    },
  });
}

/*** Reads the production finalization body instead of duplicating its release behavior in a test. */
async function extractFinalizationScript(): Promise<string> {
  const [, definition] = workflowManagedFiles;
  const rendered = await definition.render?.('.');
  if (rendered === undefined) throw new Error('Expected a managed release workflow renderer.');
  return extractScript(rendered);
}

/*** Extracts the finalization shell block from the rendered managed workflow. */
function extractScript(workflow: string): string {
  const step = workflow.indexOf('      - name: Finalize Changesets v3 tag and GitHub release');
  const marker = '        run: |\n';
  const start = workflow.indexOf(marker, step);
  const end = workflow.indexOf('\n      - name: Create the scoped rollout token', start);
  if (step === -1 || start === -1 || end === -1)
    throw new Error('Missing release finalization step.');
  return workflow
    .slice(start + marker.length, end)
    .split('\n')
    .map((line) => line.slice(10))
    .join('\n');
}

/*** Executes a Git operation within one isolated test repository. */
function git(directory: string, args: readonly string[]): string {
  return execFileSync('git', args, { cwd: directory, encoding: 'utf8' });
}
