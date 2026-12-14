import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  inspectManagedFiles,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';
import { formatYamlAsync } from '../prettier/formatYamlAsync.js';

import { createCiImpactRunnerDefinition } from './createCiImpactRunnerDefinition.js';

import { workflowManagedFiles } from './index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

test('synchronizes CI and release as shared-Prettier-stable YAML', async () => {
  const target = await createWorkflowTarget();
  const definitions = workflowManagedFiles.slice(0, 2);

  expect(await syncManagedFiles(target, definitions, { dryRun: false })).toEqual([
    { action: 'created', relativePath: '.github/workflows/ci.yml' },
    { action: 'created', relativePath: '.github/workflows/release.yml' },
  ]);

  for (const definition of definitions) {
    const contents = await readFile(join(target, definition.relativePath), 'utf8');
    expect(await formatYamlAsync(contents)).toBe(contents);
  }

  expect(await inspectManagedFiles(target, definitions)).toEqual([
    { relativePath: '.github/workflows/ci.yml', state: 'current' },
    { relativePath: '.github/workflows/release.yml', state: 'current' },
  ]);
  expect(await syncManagedFiles(target, definitions, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: '.github/workflows/ci.yml' },
    { action: 'unchanged', relativePath: '.github/workflows/release.yml' },
  ]);
});

test('skips validation only for trusted same-repository Renovate patch PRs', async () => {
  const target = await createWorkflowTarget();
  const ci = await workflowManagedFiles[0].render?.(target);

  expect(ci).toContain('  validate:');
  expect(ci).toContain("github.event_name != 'pull_request' ||");
  expect(ci).toContain('github.event.pull_request.head.repo.full_name != github.repository ||');
  expect(ci).toContain(
    `!contains(fromJSON('["renovate[bot]","ankhorage-renovate-sync[bot]"]'), github.event.pull_request.user.login) ||`,
  );
  expect(ci).toContain("!startsWith(github.head_ref, 'renovate/patch-') ||");
  expect(ci).toContain("!contains(github.event.pull_request.labels.*.name, 'renovate:patch')");
});

test('gates expensive checks on direct validation reuse without removing the validation job', async () => {
  const target = await createWorkflowTarget();
  const ci = await workflowManagedFiles[0].render?.(target);

  expect(ci).toContain('  actions: read');
  expect(ci).toContain('Validation context base=');
  expect(ci).toContain("ANKH_CI_VALIDATION_REUSE: '1'");
  expect(ci).toContain("steps.impact.outputs.reuse_build != 'true'");
  expect(ci).toContain("steps.impact.outputs.reuse_unit != 'true'");
  expect(ci).toContain("steps.impact.outputs.reuse_e2e != 'true'");
  expect(ci).toContain("steps.impact.outputs.reuse_smoke != 'true'");
  expect(ci).toContain("steps.impact.outputs.reuse_typecheck != 'true'");
  expect(ci).toContain('      - name: Run lint\n        run:');
  expect(ci).toContain('      - name: Run format check\n        run:');
  expect(ci).toContain('      - name: Check duplicate code\n        run: |');
  expect(ci).toContain("p.scripts?.['devtools:fallow:check']");
  expect(ci).toContain('bun run devtools:fallow:check');
});

test('runs the managed ownership preflight through the current Devtools source or installed provider', async () => {
  const target = await createWorkflowTarget();
  const ci = await workflowManagedFiles[0].render?.(target);

  expect(ci).toContain('      - name: Enforce managed file ownership');
  expect(ci).toContain("p.name === '@ankhorage/devtools'");
  expect(ci).toContain('bun src/cli/bin/repository.ts status .');
  expect(ci).toContain('bun ./node_modules/.bin/ankh devtools status .');
});

test('rejects pull-request edits to release-generated documentation', async () => {
  const target = await createWorkflowTarget();
  const ci = await workflowManagedFiles[0].render?.(target);

  expect(ci).toContain('      - name: Reject release-generated documentation edits');
  expect(ci).toContain("if: github.event_name == 'pull_request'");
  expect(ci).toContain('merge_base="$(git merge-base "$base_sha" "$head_sha")"');
  expect(ci).toContain('git diff --name-only "$merge_base" "$head_sha" -- README.md paradox');
  expect(ci).toContain('Release-generated documentation must be changed by the release workflow');
});

test('cancels superseded PR runs without replacing main-push runs', async () => {
  const target = await createWorkflowTarget();
  const ci = await workflowManagedFiles[0].render?.(target);

  expect(ci).toContain('    branches:\n      - main');
  expect(ci).toContain(
    'group: ci-${{ github.workflow }}-${{ github.event_name }}-${{ github.event.pull_request.number || github.run_id }}',
  );
  expect(ci).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
});

test('synchronizes the managed impact runner only with its CI workflow', async () => {
  const target = await createWorkflowTarget();
  const ciWithoutImpact = createFixtureCiWorkflow(false);
  const absentRunner = createCiImpactRunnerDefinition(ciWithoutImpact);
  expect(await syncManagedFiles(target, [absentRunner], { dryRun: false })).toEqual([]);
  expect(await Bun.file(join(target, absentRunner.relativePath)).exists()).toBe(false);

  const ciWorkflow = createFixtureCiWorkflow(true);
  const runner = createCiImpactRunnerDefinition(ciWorkflow);
  const definitions = [ciWorkflow, runner];

  expect(await syncManagedFiles(target, definitions, { dryRun: false })).toEqual([
    { action: 'created', relativePath: '.github/workflows/ci.yml' },
    { action: 'created', relativePath: '.github/scripts/ci-impact.ts' },
  ]);
  expect(await readFile(join(target, runner.relativePath), 'utf8')).toContain(
    "import { runCiImpact } from '@ankhorage/devtools/ci-impact';",
  );
  expect(await inspectManagedFiles(target, definitions)).toEqual([
    { relativePath: '.github/workflows/ci.yml', state: 'current' },
    { relativePath: '.github/scripts/ci-impact.ts', state: 'current' },
  ]);
  expect(await syncManagedFiles(target, definitions, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: '.github/workflows/ci.yml' },
    { action: 'unchanged', relativePath: '.github/scripts/ci-impact.ts' },
  ]);

  await writeFile(join(target, runner.relativePath), 'outdated runner\n');
  expect(await syncManagedFiles(target, definitions, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: '.github/workflows/ci.yml' },
    { action: 'updated', relativePath: '.github/scripts/ci-impact.ts' },
  ]);

  const removedRunner = createCiImpactRunnerDefinition(ciWithoutImpact);
  expect(
    await syncManagedFiles(target, [ciWithoutImpact, removedRunner], { dryRun: false }),
  ).toEqual([
    { action: 'updated', relativePath: '.github/workflows/ci.yml' },
    { action: 'removed', relativePath: '.github/scripts/ci-impact.ts' },
  ]);
  expect(await Bun.file(join(target, runner.relativePath)).exists()).toBe(false);
});

/*** Render a fixture workflow that either dispatches every impact suite or uses ordinary tests. */
function createFixtureCiWorkflow(withImpact: boolean) {
  return {
    relativePath: '.github/workflows/ci.yml',
    render: () =>
      withImpact
        ? `jobs:\n  validate:\n    steps:\n      - id: impact\n        run: bun .github/scripts/ci-impact.ts plan\n      - run: bun .github/scripts/ci-impact.ts unit\n      - run: bun .github/scripts/ci-impact.ts e2e\n      - run: bun .github/scripts/ci-impact.ts smoke\n`
        : 'jobs:\n  validate:\n    steps:\n      - run: bun test\n',
  };
}

/*** Create a consumer fixture that opts into managed release workflows. */
async function createWorkflowTarget(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-workflow-render-');
  temporaryDirectories.push(target);
  await mkdir(join(target, '.changeset'), { recursive: true });
  await mkdir(join(target, '.github/workflows'), { recursive: true });
  await writeFile(join(target, '.changeset/config.json'), '{}\n');
  return target;
}
