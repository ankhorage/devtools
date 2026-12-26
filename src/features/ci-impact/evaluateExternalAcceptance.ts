import type {
  AcceptanceJob,
  AcceptanceRun,
  ExternalSuiteInvocation,
} from '../../types/external-acceptance.js';

/*** Judge the push runs of one commit; anything but an executed, successful step is not a pass. */
export function evaluateExternalAcceptance(
  sourceSha: string,
  invocations: readonly ExternalSuiteInvocation[],
  runs: readonly AcceptanceRun[],
  jobsByRun: ReadonlyMap<number, readonly AcceptanceJob[]>,
): ExternalAcceptanceVerdict {
  const results = invocations.map((invocation) => {
    const label = invocation.script + ' in ' + invocation.workflow;
    const matching = runs.filter(
      (run) =>
        run.head_sha === sourceSha &&
        run.head_branch === 'main' &&
        run.path.split('@')[0] === invocation.workflow,
    );
    if (matching.length === 0) return { pending: label + ': no push run for ' + sourceSha };
    if (matching.some((run) => run.status !== 'completed')) {
      return { pending: label + ': push run has not completed' };
    }
    const proven = matching.every((run) => {
      const jobs = (jobsByRun.get(run.id) ?? []).filter((job) =>
        invocation.jobPattern.test(job.name),
      );
      return jobs.length > 0 && jobs.every((job) => hasPassed(job, sourceSha, invocation));
    });
    return proven
      ? {}
      : { failure: label + ': the suite step was missing, skipped, failed or ambiguous' };
  });
  return {
    failures: results.flatMap((result) => result.failure ?? []),
    pending: results.flatMap((result) => result.pending ?? []),
  };
}

interface ExternalAcceptanceVerdict {
  readonly failures: readonly string[];
  readonly pending: readonly string[];
}

/*** Require a successful job of the source commit that successfully executed the suite step. */
function hasPassed(
  job: AcceptanceJob,
  sourceSha: string,
  invocation: ExternalSuiteInvocation,
): boolean {
  const steps = (job.steps ?? []).filter((step) => invocation.stepPattern.test(step.name));
  return (
    job.head_sha === sourceSha &&
    job.conclusion === 'success' &&
    steps.length > 0 &&
    steps.every((step) => step.conclusion === 'success')
  );
}
