import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { isRecord } from '@ankhorage/utility/object';

import type { ExternalSuiteInvocation } from '../../types/external-acceptance.js';

import { evaluateExternalAcceptance } from './evaluateExternalAcceptance.js';
import { readAcceptanceEvidenceAsync } from './readAcceptanceEvidenceAsync.js';
import { resolveAcceptedSourceCommit } from './resolveAcceptedSourceCommit.js';
import { resolveExternalSuiteInvocations } from './resolveExternalSuiteInvocations.js';
import { resolveRequiredExternalScripts } from './resolveRequiredExternalScripts.js';

interface ExternalAcceptanceContext {
  readonly cwd?: string;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly request?: (url: string, init: RequestInit) => Promise<Response>;
  readonly waitAsync?: (milliseconds: number) => Promise<unknown>;
}

const POLL_MILLISECONDS = 30_000;
/** GitHub files push runs within seconds; a workflow without one after this never ran. */
const APPEARANCE_ATTEMPTS = 10;
const TOTAL_ATTEMPTS = 120;

/*** Block publication until the already running external suites passed for the release source. */
export async function verifyExternalAcceptanceAsync(
  context: ExternalAcceptanceContext = {},
): Promise<void> {
  const cwd = context.cwd ?? process.cwd();
  const environment = context.environment ?? process.env;
  const manifest: unknown = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'));
  if (
    isRecord(manifest) &&
    environment.HIGHEST_PUBLISHED_VERSION !== undefined &&
    manifest.version === environment.HIGHEST_PUBLISHED_VERSION
  ) {
    console.log('External acceptance: this version is already published; nothing to publish.');
    return;
  }
  const scripts = resolveRequiredExternalScripts(manifest);
  if (scripts.length === 0) {
    console.log('External acceptance: no external suites are declared.');
    return;
  }
  const sourceSha = resolveAcceptedSourceCommit(cwd);
  const invocations = await readInvocationsAsync(cwd, environment, scripts);
  const unproven = scripts.filter(
    (script) => !invocations.some((invocation) => invocation.script === script),
  );
  if (unproven.length > 0) {
    throw new Error(
      'External acceptance blocked: no push workflow step can prove ' +
        unproven.join(', ') +
        '. A step must run `bun run <script>` as its own unguarded command after checking out ' +
        'the triggering commit, without continue-on-error or working-directory.',
    );
  }
  await waitForAcceptanceAsync(sourceSha, invocations, environment, context, 1);
  console.log('External acceptance passed for ' + sourceSha + ': ' + scripts.join(', '));
}

/*** Collect invocations from every workflow except the running release workflow itself. */
async function readInvocationsAsync(
  cwd: string,
  environment: Readonly<Record<string, string | undefined>>,
  scripts: readonly string[],
): Promise<readonly ExternalSuiteInvocation[]> {
  const directory = '.github/workflows';
  const own = environment.GITHUB_WORKFLOW_REF?.split('@')[0] ?? '';
  const paths = (await readdir(join(cwd, directory)))
    .filter((file) => /\.ya?ml$/u.test(file))
    .map((file) => directory + '/' + file)
    .filter((path) => !own.endsWith('/' + path));
  const found = await Promise.all(
    paths.map(async (path) =>
      resolveExternalSuiteInvocations(path, await readFile(join(cwd, path), 'utf8'), scripts),
    ),
  );
  return found.flat();
}

/*** Poll until every invocation is proven, failing on the first final or unavailable result. */
async function waitForAcceptanceAsync(
  sourceSha: string,
  invocations: readonly ExternalSuiteInvocation[],
  environment: Readonly<Record<string, string | undefined>>,
  context: ExternalAcceptanceContext,
  attempt: number,
): Promise<void> {
  const workflows = new Set(invocations.map((invocation) => invocation.workflow));
  const { failures, pending } = await readAcceptanceEvidenceAsync(
    sourceSha,
    workflows,
    environment,
    context.request ?? fetch,
  ).then(
    ({ jobsByRun, runs }) => evaluateExternalAcceptance(sourceSha, invocations, runs, jobsByRun),
    (error: unknown) => ({ failures: [], pending: [String(error)] }),
  );
  if (failures.length > 0) {
    throw new Error('External acceptance blocked:\n' + failures.join('\n'));
  }
  if (pending.length === 0) return;
  const missing =
    attempt >= APPEARANCE_ATTEMPTS && pending.some((reason) => reason.includes('no push run'));
  if (missing || attempt >= TOTAL_ATTEMPTS) {
    throw new Error('External acceptance blocked:\n' + pending.join('\n'));
  }
  console.log('Waiting for external acceptance:\n' + pending.join('\n'));
  await (context.waitAsync ?? sleep)(POLL_MILLISECONDS);
  await waitForAcceptanceAsync(sourceSha, invocations, environment, context, attempt + 1);
}
