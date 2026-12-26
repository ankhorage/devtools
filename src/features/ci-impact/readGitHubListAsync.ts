import { isRecord } from '@ankhorage/utility/object';

/*** Read every page of one GitHub REST list, refusing truncated or unexpected responses. */
export async function readGitHubListAsync<Item>(
  url: string,
  key: string,
  token: string,
  request: (url: string, init: RequestInit) => Promise<Response>,
  page = 1,
  found: readonly Item[] = [],
): Promise<readonly Item[]> {
  const response = await request(url + '&per_page=100&page=' + String(page), {
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token },
  });
  if (!response.ok) throw new Error('GitHub API returned HTTP ' + String(response.status));
  const body: unknown = await response.json();
  const fields = new Map(Object.entries(isRecord(body) ? body : {}));
  const total = fields.get('total_count');
  const items: unknown = fields.get(key);
  if (typeof total !== 'number' || !Array.isArray(items)) {
    throw new Error('GitHub API returned an unexpected ' + key + ' response.');
  }
  const all = [...found, ...(items as readonly Item[])];
  if (all.length >= total) return all;
  if (items.length === 0) throw new Error('GitHub API returned an incomplete ' + key + ' list.');
  return readGitHubListAsync(url, key, token, request, page + 1, all);
}
