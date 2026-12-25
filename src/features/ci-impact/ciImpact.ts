import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeCiImpactGitHubOutputs, writeCiImpactGitHubSummary } from './ciImpactGitHub.js';
import { declaresMandatoryTests } from './declaresMandatoryTests.js';
import { hasValidCiImpactBunTest } from './hasValidCiImpactBunTest.js';
import { hasValidCiImpactSuites } from './hasValidCiImpactSuites.js';
import { parseCiImpactConfiguration } from './parseCiImpactConfiguration.js';
import { resolveCiValidationReuse } from './resolveCiValidationReuse.js';
import { runConfiguredUnitTests } from './runConfiguredUnitTests.js';

export type CiImpactKind = 'e2e' | 'smoke';
export type CiImpactMode = 'changed' | 'full' | 'scoped' | 'skip';

export interface CiImpactSelection {
  readonly mode: CiImpactMode;
  readonly reason: string;
  readonly scripts: readonly string[];
  readonly bunTest?: CiImpactBunTest;
}

export interface CiImpactBunTest {
  readonly roots: readonly string[];
  /** Test files below `roots` that changed runs execute regardless of the import graph. */
  readonly always?: readonly string[];
  readonly flags?: readonly string[];
}

export interface CiImpactPlan {
  readonly base: string;
  readonly e2e: CiImpactSelection;
  readonly smoke: CiImpactSelection;
  readonly unit: CiImpactSelection;
}

export interface CiImpactSuite {
  readonly kind: CiImpactKind;
  readonly paths: readonly string[];
  readonly script: string;
}

export interface CiImpactConfiguration {
  readonly complete?: Partial<Record<CiImpactKind, boolean>>;
  readonly suites?: readonly CiImpactSuite[];
  readonly unit?: CiImpactBunTest;
}

export interface CiImpactJobDecision {
  readonly fallback: boolean;
  readonly reason: string;
  readonly state: 'full' | 'selected' | 'skipped';
}

export interface CiImpactWorkflowOutput {
  readonly jobs: Readonly<Record<string, CiImpactJobDecision>>;
  readonly plan: CiImpactPlan;
  readonly version: 1;
}

interface CiImpactManifest {
  readonly ankh?: { readonly ciImpact?: unknown };
  readonly scripts?: Record<string, string>;
}

interface CiImpactExecutionContext {
  readonly cwd?: string;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

type CiImpactOperation = 'plan' | 'unit' | CiImpactKind;

const INVALID_MANDATORY_TESTS = 'Invalid mandatory unit test declaration';

/*** Select safe CI checks, using explicit suite ownership and Bun's dependency graph. */
export function planCiImpact(
  files: null | readonly string[],
  scripts: Readonly<Record<string, string | undefined>>,
  configuration: CiImpactConfiguration | undefined,
  base: string,
): CiImpactPlan {
  const full = files === null || files.some(isUnsafeChange);
  const docs = files?.every(isDocumentation) === true;
  const unitTest = configuration?.unit;
  const validUnitTest = unitTest !== undefined && hasValidCiImpactBunTest(unitTest);
  const baseSelection: CiImpactSelection = {
    mode: full ? 'full' : 'skip',
    reason: full ? 'Unsafe or unavailable diff' : 'Documentation only',
    scripts: [],
  };
  const unit: CiImpactSelection =
    scripts.test === undefined
      ? { mode: 'skip', reason: 'No test script', scripts: [] }
      : full
        ? selectUnit('full', 'Unsafe or unavailable diff', validUnitTest ? unitTest : undefined)
        : docs
          ? baseSelection
          : !validUnitTest && declaresMandatoryTests(unitTest)
            ? { mode: 'full', reason: INVALID_MANDATORY_TESTS, scripts: ['test'] }
            : validUnitTest
              ? selectUnit('changed', 'Configured Bun transitive import graph', unitTest)
              : scripts.test.trim() === 'bun test'
                ? selectUnit('changed', 'Bun transitive import graph')
                : { mode: 'full', reason: 'Unrecognized test runner', scripts: ['test'] };

  return {
    base,
    e2e: selectSuites('e2e', files, scripts, configuration, full, docs),
    smoke: selectSuites('smoke', files, scripts, configuration, full, docs),
    unit,
  };
}

/*** Keep direct Bun invocation separate from a repository's convenience test script. */
function selectUnit(
  mode: Extract<CiImpactMode, 'changed' | 'full'>,
  reason: string,
  bunTest?: CiImpactBunTest,
): CiImpactSelection {
  return { bunTest, mode, reason, scripts: ['test'] };
}

/*** Create safe, per-script GitHub Actions decisions from the canonical aggregate plan. */
export function createCiImpactWorkflowOutput(
  plan: CiImpactPlan,
  configuration: CiImpactConfiguration | undefined,
): CiImpactWorkflowOutput {
  const jobs = Object.fromEntries(
    (['e2e', 'smoke'] as const).flatMap((kind) =>
      suitesForKind(configuration, kind).map((suite) => [
        suite.script,
        createJobDecision(kind === 'e2e' ? plan.e2e : plan.smoke, suite.script),
      ]),
    ),
  );

  return { jobs, plan, version: 1 };
}

/*** Run the published CI impact command without evaluating repository values as shell commands. */
export function runCiImpact(argv: readonly string[], context: CiImpactExecutionContext = {}): void {
  const operation = parseOperation(argv);
  const cwd = context.cwd ?? process.cwd();
  const environment = context.environment ?? process.env;
  const planPath = join(environment.RUNNER_TEMP ?? '.', 'ankh-ci-impact-plan.json');

  if (operation === 'plan') {
    const { configuration, plan } = createPlan(cwd, environment);
    writeFileSync(planPath, JSON.stringify(plan), { encoding: 'utf8' });
    const output = createCiImpactWorkflowOutput(plan, configuration);
    const reuse = resolveCiValidationReuse(cwd, environment, plan);
    writeCiImpactGitHubOutputs(output, environment, reuse.checks);
    if (environment.ANKH_CI_VALIDATION_REUSE === '1') {
      console.log(
        'CI validation reuse: ' + reuse.reason + '; checks: ' + (reuse.checks.join(', ') || 'none'),
      );
      if (environment.GITHUB_STEP_SUMMARY !== undefined) {
        appendFileSync(
          environment.GITHUB_STEP_SUMMARY,
          '\n### CI validation reuse\n\n' +
            reuse.reason +
            '\n\nChecks: ' +
            (reuse.checks.join(', ') || 'none') +
            '\n',
        );
      }
    }
    console.log(JSON.stringify(output, null, 2));
    writeCiImpactGitHubSummary(plan, environment);
    return;
  }

  const plan = JSON.parse(readFileSync(planPath, 'utf8')) as CiImpactPlan;
  runPlan(plan, operation, cwd);
}

/*** Select scoped suites only when an exhaustive and unambiguous repository declaration is valid. */
function selectSuites(
  kind: CiImpactKind,
  files: null | readonly string[],
  scripts: Readonly<Record<string, string | undefined>>,
  configuration: CiImpactConfiguration | undefined,
  full: boolean,
  docs: boolean,
): CiImpactSelection {
  const scriptMap = new Map(Object.entries(scripts));
  const defaults = (kind === 'e2e' ? ['test:e2e'] : ['test:smoke', 'test:standalone']).filter(
    (name) => scriptMap.get(name) !== undefined,
  );
  const suites = suitesForKind(configuration, kind);
  const validSuites = hasValidCiImpactSuites(suites, scriptMap);
  const fallbackScripts =
    defaults.length > 0
      ? defaults
      : suites.map((suite) => suite.script).filter((script) => scriptMap.get(script) !== undefined);

  if (fallbackScripts.length === 0)
    return { mode: 'skip', reason: 'No suite scripts', scripts: [] };
  if (docs) return { mode: 'skip', reason: 'Documentation only', scripts: [] };
  if (full) return { mode: 'full', reason: 'Unsafe or unavailable diff', scripts: fallbackScripts };
  if (
    (kind === 'e2e' ? configuration?.complete?.e2e : configuration?.complete?.smoke) !== true ||
    !validSuites
  ) {
    return { mode: 'full', reason: 'No complete suite mapping', scripts: fallbackScripts };
  }
  const runtimeFiles = (files ?? []).filter((file) => !isDocumentation(file));
  const matches = runtimeFiles.map((file) =>
    suites.filter((suite) => suite.paths.some((pattern) => matchesPath(file, pattern))),
  );
  if (matches.some((found) => found.length === 0)) {
    return { mode: 'full', reason: 'Ambiguous or unmapped changed file', scripts: fallbackScripts };
  }
  return {
    mode: 'scoped',
    reason: 'Explicit complete suite mapping',
    scripts: [...new Set(matches.flat().map((suite) => suite.script))],
  };
}

/*** Read only well-formed suite declarations from untrusted package metadata. */
function suitesForKind(
  configuration: CiImpactConfiguration | undefined,
  kind: CiImpactKind,
): readonly CiImpactSuite[] {
  return configuration?.suites?.filter((suite) => suite.kind === kind) ?? [];
}

/*** Classify a declared script from the aggregate selection without allowing an implied pass. */
function createJobDecision(selection: CiImpactSelection, script: string): CiImpactJobDecision {
  if (selection.mode === 'full') {
    return { fallback: true, reason: selection.reason, state: 'full' };
  }
  if (selection.mode === 'skip') {
    return { fallback: false, reason: selection.reason, state: 'skipped' };
  }
  return selection.scripts.includes(script)
    ? { fallback: false, reason: selection.reason, state: 'selected' }
    : { fallback: false, reason: selection.reason, state: 'skipped' };
}

/*** Conservatively identify changes that invalidate impact pruning. */
function isUnsafeChange(file: string): boolean {
  return (
    /^(?:\.github\/|\.agents\/|scripts\/|tools\/|test\/|tests\/|config\/)/u.test(file) ||
    /(?:^|\/)[^/]*\.config\.[^/]+$/u.test(file) ||
    /(?:^|\/)(?:[^/]+\.lock|[^/]+\.lockb|(?:bun|package)-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/u.test(
      file,
    ) ||
    /^(?:package\.json|bunfig\.toml|AGENTS\.md|tsconfig[^/]*|playwright\.config\.[^/]+|vitest\.config\.[^/]+|jest\.config\.[^/]+|eslint\.config\.[^/]+|\.env[^/]*)$/u.test(
      file,
    )
  );
}

/*** Classify files whose changes cannot influence runtime test execution. */
function isDocumentation(file: string): boolean {
  return (
    file.startsWith('docs/') ||
    file.startsWith('.changeset/') ||
    (/\.(?:md|mdx)$/u.test(file) && !isUnsafeChange(file)) ||
    file === 'LICENSE'
  );
}

/*** Match one declared path or its explicit recursive directory ownership. */
function matchesPath(file: string, pattern: string): boolean {
  return pattern.endsWith('/**') ? file.startsWith(pattern.slice(0, -2)) : file === pattern;
}

/*** Read Git's binary-safe status output, failing closed for removals, renames, and invalid refs. */
function readChangedFiles(base: string, cwd: string): null | readonly string[] {
  if (!/^[a-f0-9]{40}$/u.test(base)) return null;
  try {
    execFileSync('git', ['cat-file', '-e', base + '^{commit}'], { cwd, stdio: 'ignore' });
    const output = execFileSync(
      'git',
      ['diff', '--name-status', '--no-renames', '-z', base, 'HEAD', '--'],
      { cwd, encoding: 'utf8' },
    );
    const items = output.split('\0').filter(Boolean);
    if (items.length % 2 !== 0) return null;
    const changes = Array.from({ length: items.length / 2 }, (_, index) => ({
      path: items[index * 2 + 1],
      status: items[index * 2],
    }));
    return changes.every((item) => /^[AMT]$/u.test(item.status) && !item.path.includes('\n'))
      ? changes.map((item) => item.path)
      : null;
  } catch {
    return null;
  }
}

/*** Produce a full plan when the workflow cannot prove a trustworthy PR delta. */
function createPlan(
  cwd: string,
  environment: Readonly<Record<string, string | undefined>>,
): {
  readonly configuration: CiImpactConfiguration | undefined;
  readonly plan: CiImpactPlan;
} {
  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as CiImpactManifest;
  const base =
    environment.GITHUB_EVENT_NAME === 'pull_request' ? (environment.ANKH_CI_BASE_SHA ?? '') : '';
  const files = base ? readChangedFiles(base, cwd) : null;
  const declaration = manifest.ankh?.ciImpact;
  const configuration = parseCiImpactConfiguration(declaration);
  const plan = planCiImpact(files, manifest.scripts ?? {}, configuration, base);
  // Parsing drops a malformed declaration, so inspect the raw metadata before trusting the graph.
  const lostMandatoryTests =
    plan.unit.mode === 'changed' &&
    configuration?.unit === undefined &&
    declaresMandatoryTests((declaration as undefined | { readonly unit?: unknown })?.unit);
  return {
    configuration,
    plan: lostMandatoryTests
      ? { ...plan, unit: { mode: 'full', reason: INVALID_MANDATORY_TESTS, scripts: ['test'] } }
      : plan,
  };
}

/*** Execute an already saved CI plan without shell interpolation. */
function runPlan(plan: CiImpactPlan, kind: 'unit' | CiImpactKind, cwd: string): void {
  const selection = kind === 'unit' ? plan.unit : kind === 'e2e' ? plan.e2e : plan.smoke;
  if (selection.mode === 'skip') return;
  if (kind === 'unit' && selection.bunTest !== undefined) {
    runConfiguredUnitTests(selection.bunTest, selection.mode, plan.base, cwd);
    return;
  }
  if (kind === 'unit' && selection.mode === 'changed') {
    execFileSync('bun', ['test', '--changed=' + plan.base], { cwd, stdio: 'inherit' });
    return;
  }
  for (const script of selection.scripts) {
    execFileSync('bun', ['run', script], { cwd, stdio: 'inherit' });
  }
}

/*** Restrict the public command to known operations before it reads or executes repository state. */
function parseOperation(argv: readonly string[]): CiImpactOperation {
  if (argv.length !== 1 || !['e2e', 'plan', 'smoke', 'unit'].includes(argv[0] ?? '')) {
    throw new Error('Expected exactly one operation: plan, unit, e2e, or smoke.');
  }
  return argv[0] as CiImpactOperation;
}
