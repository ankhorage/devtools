import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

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
  await writeFile(
    join(bin, 'gh'),
    '#!/usr/bin/env bash\nif [ "$1" = "release" ] && [ "$2" = "view" ]; then exit 1; fi\nexit 0\n',
  );
  await chmod(join(bin, 'gh'), 0o755);
  return { bin, directory, releaseSha, remote };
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
): void {
  execFileSync('bash', ['-e', '-c', script], {
    cwd: fixture.directory,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_REPOSITORY: 'fixture/repository',
      GH_TOKEN: 'fixture-token',
      PATH: `${fixture.bin}:${process.env.PATH}`,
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
