import type { AcceptanceJob, AcceptanceRun } from '../../types/external-acceptance.js';

import { readGitHubListAsync } from './readGitHubListAsync.js';

/*** Read the push runs of one commit and the latest jobs of every completed run. */
export async function readAcceptanceEvidenceAsync(
  sourceSha: string,
  workflows: ReadonlySet<string>,
  environment: Readonly<Record<string, string | undefined>>,
  request: (url: string, init: RequestInit) => Promise<Response>,
): Promise<{
  readonly jobsByRun: ReadonlyMap<number, readonly AcceptanceJob[]>;
  readonly runs: readonly AcceptanceRun[];
}> {
  const repository =
    (environment.GITHUB_API_URL ?? 'https://api.github.com') +
    '/repos/' +
    (environment.GITHUB_REPOSITORY ?? '');
  const readAll = async <Item>(path: string, key: string) =>
    readGitHubListAsync<Item>(repository + path, key, environment.GH_TOKEN ?? '', request);
  const runs = (
    await readAll<AcceptanceRun>(
      '/actions/runs?head_sha=' + sourceSha + '&event=push&branch=main',
      'workflow_runs',
    )
  ).filter((run) => workflows.has(run.path.split('@')[0] ?? ''));
  const jobs = await Promise.all(
    runs
      .filter((run) => run.status === 'completed')
      .map(
        async (run) =>
          [
            run.id,
            await readAll<AcceptanceJob>(
              '/actions/runs/' + String(run.id) + '/jobs?filter=latest',
              'jobs',
            ),
          ] as const,
      ),
  );
  return { jobsByRun: new Map(jobs), runs };
}
