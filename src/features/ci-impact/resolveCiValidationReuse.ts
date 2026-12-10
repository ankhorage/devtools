import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import type { CiImpactPlan } from './ciImpact.js';
import { isEquivalentCiSource } from './isEquivalentCiSource.js';

/*** Reuse only directly successful checks from the preceding equivalent PR validation. */
export function resolveCiValidationReuse(
  cwd: string,
  environment: Readonly<Record<string, string | undefined>>,
  plan: CiImpactPlan,
): ValidationReuse {
  if (
    environment.ANKH_CI_VALIDATION_REUSE !== '1' ||
    environment.GITHUB_EVENT_NAME !== 'pull_request'
  ) {
    return { checks: [], reason: 'Validation reuse not enabled for this workflow event' };
  }
  try {
    return resolvePreviousValidation(cwd, environment, plan);
  } catch {
    return {
      checks: [],
      reason: 'Previous validation or source equivalence could not be established',
    };
  }
}

type Check = 'build' | 'unit' | 'e2e' | 'smoke' | 'typecheck';
interface ValidationReuse {
  readonly checks: readonly Check[];
  readonly reason: string;
}
type Environment = Readonly<Record<string, string | undefined>>;
interface PullRequest {
  readonly number: number;
  readonly head: {
    readonly sha: string;
    readonly ref: string;
    readonly repo: { readonly full_name: string };
  };
  readonly base: { readonly sha: string };
}
interface WorkflowRun {
  readonly id: number;
  readonly run_number: number;
  readonly run_attempt: number;
  readonly head_sha: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly head_repository: { readonly full_name: string } | null;
  readonly pull_requests: readonly { readonly number: number }[];
}
interface WorkflowStep {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
}
interface WorkflowJob {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly steps: readonly WorkflowStep[];
}

const SHA = /^[a-f0-9]{40}$/u;
const STEP_NAMES = {
  build: 'Run build',
  unit: 'Run unit tests',
  e2e: 'Run E2E tests',
  smoke: 'Run Smoke tests',
  typecheck: 'Run typecheck',
} as const;

/*** Bind the current checkout, previous run and actual merge tree before selecting checks. */
function resolvePreviousValidation(
  cwd: string,
  environment: Environment,
  plan: CiImpactPlan,
): ValidationReuse {
  const request = readPullRequest(cwd, environment, plan.base);
  const repository = environment.GITHUB_REPOSITORY ?? '';
  const previous = findPreviousRun(repository, request, environment);
  const steps = readPreviousSteps(repository, previous);
  const tree = git(cwd, ['merge-tree', '--write-tree', request.base.sha, previous.head_sha]).trim();
  const marker =
    'Validation context base=' + request.base.sha + ' head=' + previous.head_sha + ' tree=' + tree;
  if (!SHA.test(tree) || !hasSuccessfulStep(steps, marker)) {
    throw new Error('Previous validation context unavailable');
  }
  git(cwd, ['merge-base', '--is-ancestor', previous.head_sha, request.head.sha]);
  if (
    git(cwd, ['diff', '--name-status', '--no-renames', '-z', request.base.sha, tree]) !==
    git(cwd, ['diff', '--name-status', '--no-renames', '-z', request.base.sha, 'HEAD'])
  ) {
    throw new Error('Test impact changed');
  }
  verifyEquivalentChanges(cwd, tree);
  const checks = selectReusableChecks(cwd, plan, steps);
  return {
    checks,
    reason:
      'Equivalent source; direct successful steps from run ' +
      previous.id +
      ', attempt ' +
      previous.run_attempt +
      ', head ' +
      previous.head_sha,
  };
}

/*** Require the same-repository PR merge checkout and unchanged workflow authority. */
function readPullRequest(cwd: string, environment: Environment, base: string): PullRequest {
  const event = JSON.parse(readFileSync(environment.GITHUB_EVENT_PATH ?? '', 'utf8')) as {
    readonly pull_request: PullRequest;
  };
  const request = event.pull_request;
  if (
    !/^[\w.-]+\/[\w.-]+$/u.test(environment.GITHUB_REPOSITORY ?? '') ||
    request.head.repo.full_name !== environment.GITHUB_REPOSITORY ||
    environment.GITHUB_REF !== 'refs/pull/' + request.number + '/merge' ||
    request.base.sha !== base ||
    !SHA.test(base) ||
    !SHA.test(request.head.sha) ||
    git(cwd, ['rev-parse', 'HEAD']).trim() !== environment.GITHUB_SHA ||
    git(cwd, ['rev-parse', 'HEAD^1']).trim() !== base ||
    git(cwd, ['rev-parse', 'HEAD^2']).trim() !== request.head.sha
  ) {
    throw new Error('Unverified pull request checkout');
  }
  git(cwd, ['diff', '--quiet', 'HEAD', '--']);
  git(cwd, ['diff', '--quiet', base, 'HEAD', '--', '.github', '.agents', 'AGENTS.md']);
  return request;
}

/*** Choose the immediate preceding run for this PR, never cherry-pick older successful runs. */
function findPreviousRun(
  repository: string,
  request: PullRequest,
  environment: Environment,
): WorkflowRun {
  const response = githubApi<{ readonly workflow_runs: readonly WorkflowRun[] }>(
    'repos/' +
      repository +
      '/actions/workflows/ci.yml/runs?event=pull_request&per_page=30&branch=' +
      encodeURIComponent(request.head.ref),
  );
  const run = response.workflow_runs
    .filter(
      (candidate) =>
        candidate.run_number < Number(environment.GITHUB_RUN_NUMBER) &&
        candidate.head_repository?.full_name === repository &&
        candidate.pull_requests.some((pull) => pull.number === request.number),
    )
    .sort((left, right) => right.run_number - left.run_number)
    .at(0);
  if (
    run?.status !== 'completed' ||
    !['success', 'failure'].includes(run.conclusion ?? '') ||
    !Number.isSafeInteger(run.id) ||
    !Number.isSafeInteger(run.run_attempt) ||
    !SHA.test(run.head_sha) ||
    run.head_sha === request.head.sha
  ) {
    throw new Error('No completed preceding validation');
  }
  return run;
}

/*** Read the actual attempt's completed validate job rather than its aggregate result. */
function readPreviousSteps(repository: string, run: WorkflowRun): readonly WorkflowStep[] {
  const response = githubApi<{ readonly jobs: readonly WorkflowJob[] }>(
    'repos/' +
      repository +
      '/actions/runs/' +
      run.id +
      '/attempts/' +
      run.run_attempt +
      '/jobs?per_page=100',
  );
  const jobs = response.jobs.filter((job) => job.name === 'validate');
  const job = jobs.at(0);
  if (
    jobs.length !== 1 ||
    job?.status !== 'completed' ||
    !['success', 'failure'].includes(job.conclusion ?? '')
  ) {
    throw new Error('No completed validation job');
  }
  return job.steps;
}

/*** Require a unique completed successful step; skipped and missing steps are not evidence. */
function hasSuccessfulStep(steps: readonly WorkflowStep[], name: string): boolean {
  const matching = steps.filter((step) => step.name === name);
  return (
    matching.length === 1 &&
    matching[0].status === 'completed' &&
    matching[0].conclusion === 'success'
  );
}

/*** Only permit modified regular files, with no change to paths, modes or other inputs. */
function verifyEquivalentChanges(cwd: string, tree: string): void {
  const raw = git(cwd, ['diff', '--raw', '--no-renames', '-z', tree, 'HEAD', '--']);
  const entries = raw.split('\0');
  const changes = entries.slice(0, -1);
  if (entries.at(-1) !== '' || changes.length === 0 || changes.length % 2 !== 0) {
    throw new Error('No supported source delta');
  }
  const require = createRequire(import.meta.url);
  const formatter = join(dirname(require.resolve('prettier/package.json')), 'bin/prettier.cjs');
  for (const [index, entry] of changes.entries()) {
    if (index % 2 !== 0) continue;
    const path = changes[index + 1];
    if (
      !/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M$/u.test(entry) ||
      !/^src\/[\w@./-]+\.tsx?$/u.test(path)
    ) {
      throw new Error('Unsupported source delta');
    }
    const previous = git(cwd, ['show', tree + ':' + path]);
    const current = git(cwd, ['show', 'HEAD:' + path]);
    if (
      !isEquivalentCiSource(path, previous, current, (source) =>
        execFileSync('node', [formatter, '--stdin-filepath', path], {
          cwd,
          input: source,
          encoding: 'utf8',
          timeout: 15_000,
          maxBuffer: 8 * 1024 * 1024,
          stdio: ['pipe', 'pipe', 'ignore'],
        }),
      )
    ) {
      throw new Error('Source equivalence not established');
    }
  }
}

/*** Retain build whenever another runtime check or a self-hosted tool needs its output. */
function selectReusableChecks(
  cwd: string,
  plan: CiImpactPlan,
  steps: readonly WorkflowStep[],
): readonly Check[] {
  const checks = (
    [
      ['unit', STEP_NAMES.unit],
      ['e2e', STEP_NAMES.e2e],
      ['smoke', STEP_NAMES.smoke],
      ['typecheck', STEP_NAMES.typecheck],
    ] as const
  )
    .filter(([, name]) => hasSuccessfulStep(steps, name))
    .map(([check]) => check);
  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as {
    readonly name?: string;
    readonly scripts?: Record<string, string>;
    readonly ankh?: { readonly apm?: unknown };
  };
  const needsBuild =
    ['@ankhorage/devtools', '@ankhorage/doctor'].includes(manifest.name ?? '') ||
    manifest.ankh?.apm !== undefined ||
    (manifest.scripts?.typecheck !== undefined && !checks.includes('typecheck')) ||
    (
      [
        ['unit', plan.unit],
        ['e2e', plan.e2e],
        ['smoke', plan.smoke],
      ] as const
    ).some(([kind, selection]) => selection.mode !== 'skip' && !checks.includes(kind));
  return !needsBuild && hasSuccessfulStep(steps, STEP_NAMES.build) ? [...checks, 'build'] : checks;
}

/*** Read Git metadata without shell interpolation. */
function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 15_000,
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/*** Use the runner's read-only Actions token and a bounded GitHub CLI request. */
function githubApi<T>(endpoint: string): T {
  return JSON.parse(
    execFileSync('gh', ['api', endpoint], {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ) as T;
}
