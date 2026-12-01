import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';
import { afterEach, describe, expect, test } from 'bun:test';

import {
  inspectManagedFiles,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';
import { workflowManagedFiles } from './index.js';
import { readCurrentDoctorVersion } from './readCurrentDoctorVersion.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

describe('managed workflows', () => {
  test('render the Doctor release that supports Node ESM catalog imports', async () => {
    const doctorVersion = readCurrentDoctorVersion();

    for (const definition of workflowManagedFiles.slice(0, 2)) {
      const rendered = await definition.render?.('.');
      expect(rendered).toContain(
        `bunx @ankhorage/doctor@${doctorVersion} validate . --enforce-repository-metadata`,
      );
    }
  });

  test('render the canonical Bun and Node runtime policies', async () => {
    for (const definition of workflowManagedFiles.slice(0, 2)) {
      expect(definition.render).toBeDefined();
      const rendered = await definition.render?.('.');
      expect(rendered).toContain(`bun-version: '${REPOSITORY_RULE_METADATA.runtime.bun.version}'`);
      expect(rendered).toContain(
        `node-version: '${REPOSITORY_RULE_METADATA.runtime.node.setupVersion}'`,
      );
      expect(rendered).not.toContain('__ANKH_BUN_VERSION__');
      expect(rendered).not.toContain('__ANKH_NODE_VERSION__');
      expect(rendered).not.toContain('__ANKH_CHANGESETS_');
    }
  });

  test('renders canonical Changesets commands and verifies release candidates before publication', async () => {
    const ci = await workflowManagedFiles[0].render?.('.');
    const release = await workflowManagedFiles[1].render?.('.');

    if (release === undefined) throw new Error('Expected the managed release workflow renderer.');

    expect(ci).toContain(REPOSITORY_RULE_METADATA.changesets.workflowCommands.status);
    expect(release).toContain(REPOSITORY_RULE_METADATA.changesets.workflowCommands.version);
    expect(release).toContain(REPOSITORY_RULE_METADATA.changesets.workflowCommands.publish);
    expect(release).toContain('id: release');
    expect(release).toContain('git checkout -B main origin/main');
    expect(release).toContain('git push origin HEAD:main');
    expect(release).toContain('chore(release): version packages [skip ci]');
    expectVerifiedReleaseCandidateWorkflow(release);
    expect(release).not.toContain('changesets/action');
    expect(release).not.toContain('changeset-release/main');
    expect(release).toContain('Finalize Changesets v3 tag and GitHub release');
    expect(release).not.toContain('bunx changeset');
  });
});

/*** Assert that release publication follows the verified candidate rather than committing beforehand. */
function expectVerifiedReleaseCandidateWorkflow(release: string): void {
  expect(release).toContain('Prepare versioned release candidate');
  expect(release).toContain('Verify standalone packed install');
  expect(release).toContain('Commit verified release candidate');
  expect(release.indexOf('Prepare versioned release candidate')).toBeLessThan(
    release.indexOf('Verify standalone packed install'),
  );
  expect(release.indexOf('Verify standalone packed install')).toBeLessThan(
    release.indexOf('Commit verified release candidate'),
  );
  expect(release).toContain('id: commit-release');
  expect(release).toContain('release_sha: ${{ steps.commit-release.outputs.release_sha }}');
  expect(release).not.toContain('git rebase origin/main');
}

test('dispatches every published Ankhorage package to the trusted Renovate rollout', async () => {
  const release = await workflowManagedFiles[1].render?.('.');

  if (release === undefined) throw new Error('Expected the managed release workflow renderer.');

  expect(release).toContain(
    'actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc',
  );
  expect(release).toContain('repositories: renovate');
  expect(release).toContain('permission-contents: write');
  expect(release).toContain('permission-workflows: write');
  expect(release.match(/permission-workflows: write/gu)).toHaveLength(2);
  expect(release).toContain('github-token: ${{ steps.rollout-token.outputs.token }}');
  expect(release).not.toContain("needs.release.outputs.package_name == '@ankhorage/devtools'");
  expect(release).toContain('!/^@ankhorage\\/[a-z0-9][a-z0-9-]*$/.test');
  expect(release).toContain("event_type: 'package-release'");
  expect(release).not.toContain("event_type: 'devtools-release'");
  expect(release).toContain('package_name: release.name');
  expect(release).toContain('version: release.version');
  expect(release).toContain('source_repository: release.sourceRepository');
  expect(release).toContain('PUBLISHED_SOURCE_REPOSITORY: ${{ github.repository }}');
  expect(release).toContain("repo: 'renovate'");
  expect(release).toContain(
    'Changesets must report one exact published Ankhorage package identity.',
  );
});

test('fails release with an actionable diagnostic when the scoped App token is unavailable', async () => {
  const release = await workflowManagedFiles[1].render?.('.');
  if (release === undefined) throw new Error('Expected the managed release workflow renderer.');

  expect(release).toContain('continue-on-error: true');
  expect(release).toContain("if: steps.release-token.outcome == 'failure'");
  expect(release).toContain('Renovate Sync App repository access required');
  expect(release).toContain('ankhorage-renovate-sync GitHub App is installed and authorized');
  expect(release).toContain('https://github.com/ankhorage/renovate/issues/115');
  expect(release).toContain('exit 1');
  expect(release).toContain('token: ${{ steps.release-token.outputs.token }}');
  expect(release.indexOf('Diagnose unavailable scoped release token')).toBeLessThan(
    release.indexOf('Checkout repository'),
  );
});

test('diagnoses npm scope authorization when an initial package publish fails', async () => {
  const release = await workflowManagedFiles[1].render?.('.');
  if (release === undefined) throw new Error('Expected the managed release workflow renderer.');

  expect(release).toContain('package_absent=false');
  expect(release).toContain('npm view "$package_name" version --json > "$registry_evidence"');
  expect(release).toContain("p.error?.code !== 'E404'");
  expect(release).toContain(
    `if ! ${REPOSITORY_RULE_METADATA.changesets.workflowCommands.publish}; then`,
  );
  expect(release).toContain('npm scope publish access required');
  expect(release).toContain('Read and write (publish and stage) access to the @ankhorage scope');
  expect(release).toContain('The already-versioned release commit on main is reusable');
  expect(release).toContain('do not create another version bump');
  expect(release).toContain('https://github.com/ankhorage/devtools/issues/225');
});

test('regenerates structure evidence and docs after versioning before the release commit', async () => {
  const release = await workflowManagedFiles[1].render?.('.');
  if (release === undefined) throw new Error('Expected the managed release workflow renderer.');

  const versionIndex = release.indexOf(
    REPOSITORY_RULE_METADATA.changesets.workflowCommands.version,
  );
  const structureIndex = release.indexOf('node ./dist/cli/bin/structure.js build .');
  const docsIndex = release.indexOf('bun run docs');
  const commitIndex = release.indexOf('git commit -m "chore(release): version packages [skip ci]"');
  const candidateIndex = release.indexOf('      - name: Prepare versioned release candidate');

  expect(release).toContain('if [ "$before_version" != "$after_version" ]; then');
  expect(release.indexOf('GITHUB_TOKEN: ${{ steps.release-token.outputs.token }}')).toBeGreaterThan(
    candidateIndex,
  );
  expect(release).toContain('process.exit(p.ankh?.structure === undefined ? 1 : 0)');
  expect(release).toContain('process.exit(p.scripts?.docs ? 0 : 1)');
  expect(versionIndex).toBeGreaterThanOrEqual(0);
  expect(structureIndex).toBeGreaterThan(versionIndex);
  expect(docsIndex).toBeGreaterThan(structureIndex);
  expect(commitIndex).toBeGreaterThan(docsIndex);
});

describe('managed Atlas audit', () => {
  test('renders the pinned blocking audit and diagnostic artifact for source repositories', async () => {
    const target = await createWorkflowTarget();
    await mkdir(join(target, 'src'));

    const ci = await workflowManagedFiles[0].render?.(target);

    expect(ci).toContain(REPOSITORY_RULE_METADATA.atlasAudit.command);
    expect(ci).toContain(
      `if: always() && hashFiles('${REPOSITORY_RULE_METADATA.atlasAudit.artifactPath}') != ''`,
    );
    expect(ci).toContain(`name: ${REPOSITORY_RULE_METADATA.atlasAudit.artifactName}`);
    expect(ci).toContain(`path: ${REPOSITORY_RULE_METADATA.atlasAudit.artifactPath}`);
    expect(ci).not.toContain('PKGViz');
    expect(ci).not.toContain('__ANKH_PKGVIZ_AUDIT_STEPS__');
  });

  test('omits the audit from repositories without analyzable source', async () => {
    const target = await createWorkflowTarget();

    const ci = await workflowManagedFiles[0].render?.(target);

    expect(ci).not.toContain('Enforce Atlas cyclic-dependencies rule');
    expect(ci).not.toContain('atlas-audit.json');
    expect(ci?.endsWith('\n')).toBe(true);
    expect(ci?.endsWith('\n\n')).toBe(false);
  });
});

describe('managed CI Changesets contract', () => {
  test('treats no pull-request-owned Changeset as intentional no-release work', async () => {
    const ci = await workflowManagedFiles[0].render?.('.');

    expect(ci).toContain(
      `      - name: Check changesets
        if: github.event_name == 'pull_request'
        run: |
          base_sha='\${{ github.event.pull_request.base.sha }}'
          head_sha='\${{ github.event.pull_request.head.sha }}'`,
    );
    expect(ci).toContain('No pull-request-owned Changeset files; no release requested.');
    expect(ci).toContain('Empty Changesets are not supported. Remove ');
    expect(ci).toContain('git branch --force main "$base_sha"');
    expect(ci).toContain(REPOSITORY_RULE_METADATA.changesets.workflowCommands.status);
    expect(REPOSITORY_RULE_METADATA.changesets.packageScripts['changeset:status']).toContain(
      '--since=origin/main',
    );
  });
});

describe('managed Renovate workflow', () => {
  test('pins the Renovate workflow and passes scoped App credentials', async () => {
    const definition = getRenovateWorkflowDefinition();
    const rendered = await definition.render?.('.');

    expect(rendered).toMatch(
      /ankhorage\/renovate\/\.github\/workflows\/changeset\.yml@[0-9a-f]{40}/u,
    );
    expect(rendered).toContain("github.event.pull_request.user.login == 'renovate[bot]'");
    expect(rendered).toContain(
      "github.event.pull_request.user.login == 'ankhorage-renovate-sync[bot]'",
    );
    expect(rendered).toContain('      - labeled');
    expect(rendered).toContain(
      'group: renovate-${{ github.repository }}-${{ github.event.pull_request.number }}',
    );
    expect(rendered).toContain('cancel-in-progress: true');
    const template = await readFile(new URL('./files/renovate.yml', import.meta.url), 'utf8');
    const ownerWorkflow = await readFile(
      new URL('../../../.github/workflows/renovate.yml', import.meta.url),
      'utf8',
    );
    const digestPattern =
      /ankhorage\/renovate\/\.github\/workflows\/changeset\.yml@([0-9a-f]{40})/u;
    const ownerDigest = digestPattern.exec(ownerWorkflow)?.[1];
    expect(ownerDigest).toBeDefined();
    expect(digestPattern.exec(template)?.[1]).toBe(ownerDigest);
    expect(rendered).toContain('contents: read');
    expect(rendered).toContain('checks: read');
    expect(rendered).toContain('issues: read');
    expect(rendered).toContain('statuses: read');
    expect(rendered).not.toContain('actions: write');
    expect(rendered).toContain(
      'renovate_sync_client_id: ${{ vars.ANKHORAGE_RENOVATE_SYNC_CLIENT_ID }}',
    );
    expect(rendered).toContain(
      'renovate_sync_private_key: ${{ secrets.ANKHORAGE_RENOVATE_SYNC_PRIVATE_KEY }}',
    );

    const ci = await workflowManagedFiles[0].render?.('.');
    expect(ci).toContain('workflow_dispatch:');
  });
});

test('preserves a valid Renovate-managed digest across status, dry-run, and sync', async () => {
  const target = await createWorkflowTarget();
  const definition = getRenovateWorkflowDefinition();
  const bootstrap = await definition.render?.(target);
  if (bootstrap === undefined) throw new Error('Expected the Renovate workflow renderer.');

  const preserved = bootstrap.replace(
    /(changeset\.yml@)[0-9a-f]{40}/u,
    `$1${PRESERVED_RENOVATE_DIGEST}`,
  );
  const workflowPath = join(target, definition.relativePath);
  const legacy = bootstrap.replace(/ # renovate: workflow=v\d+\.\d+\.\d+/u, '');
  const outdated = preserved.replace('contents: read', 'contents: none');
  await writeFile(workflowPath, outdated);

  expect(await inspectManagedFiles(target, [definition])).toEqual([
    { relativePath: definition.relativePath, state: 'outdated' },
  ]);
  expect(await syncManagedFiles(target, [definition], { dryRun: true })).toEqual([
    { relativePath: definition.relativePath, action: 'would-update' },
  ]);
  expect(await readFile(workflowPath, 'utf8')).toBe(outdated);
  expect(await syncManagedFiles(target, [definition], { dryRun: false })).toEqual([
    { relativePath: definition.relativePath, action: 'updated' },
  ]);
  expect(await readFile(workflowPath, 'utf8')).toBe(preserved);
  expect(await syncManagedFiles(target, [definition], { dryRun: false })).toEqual([
    { relativePath: definition.relativePath, action: 'unchanged' },
  ]);
  await writeFile(workflowPath, legacy);
  expect(await syncManagedFiles(target, [definition], { dryRun: false })).toEqual([
    { relativePath: definition.relativePath, action: 'updated' },
  ]);
  expect(await readFile(workflowPath, 'utf8')).toBe(bootstrap);
  expect(await syncManagedFiles(target, [definition], { dryRun: false })).toEqual([
    { relativePath: definition.relativePath, action: 'unchanged' },
  ]);
});

test('rejects mutable and ambiguous Renovate workflow references', async () => {
  const target = await createWorkflowTarget();
  const definition = getRenovateWorkflowDefinition();
  const bootstrap = await definition.render?.(target);
  if (bootstrap === undefined) throw new Error('Expected the Renovate workflow renderer.');
  const workflowPath = join(target, definition.relativePath);
  const legacy = bootstrap.replace(/ # renovate: workflow=v\d+\.\d+\.\d+/u, '');

  await writeFile(
    workflowPath,
    bootstrap.replace(/changeset\.yml@[0-9a-f]{40}/u, 'changeset.yml@main'),
  );
  expect(definition.render?.(target)).rejects.toThrow(
    'Expected exactly one immutable Renovate workflow release in the target workflow.',
  );

  await writeFile(
    workflowPath,
    `${bootstrap}    uses: ankhorage/renovate/.github/workflows/changeset.yml@${PRESERVED_RENOVATE_DIGEST} # renovate: workflow=v0.3.17\n`,
  );
  expect(definition.render?.(target)).rejects.toThrow(
    'Expected exactly one immutable Renovate workflow release in the target workflow.',
  );

  await writeFile(workflowPath, `${bootstrap}${legacy}`);
  expect(definition.render?.(target)).rejects.toThrow(
    'Expected exactly one immutable Renovate workflow release in the target workflow.',
  );

  await writeFile(
    workflowPath,
    `${bootstrap}    uses: ankhorage/renovate/.github/workflows/changeset.yml@main\n`,
  );
  expect(definition.render?.(target)).rejects.toThrow(
    'Expected exactly one immutable Renovate workflow release in the target workflow.',
  );

  await writeFile(workflowPath, bootstrap.replace('workflow=v0.3.17', 'workflow=0.3.17'));
  expect(definition.render?.(target)).rejects.toThrow(
    'Expected exactly one immutable Renovate workflow release in the target workflow.',
  );
});

function getRenovateWorkflowDefinition() {
  const definition = workflowManagedFiles.find(
    ({ relativePath }) => relativePath === '.github/workflows/renovate.yml',
  );
  if (definition === undefined) throw new Error('Missing managed Renovate workflow definition.');
  return definition;
}

async function createWorkflowTarget(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-workflow-');
  temporaryDirectories.push(target);
  await mkdir(join(target, '.github/workflows'), { recursive: true });
  return target;
}

const PRESERVED_RENOVATE_DIGEST = 'f'.repeat(40);
