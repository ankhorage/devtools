import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { ManagedFileDefinition } from '../../features/managed-files/managedFiles.js';

const TRACKED_DOCUMENTATION_PATTERNS = new Set(['docs', 'docs/', '/docs', '/docs/']);
const TOOL_CACHE_PATTERNS = ['.eslintcache', 'node_modules/.cache/prettier/.prettier-cache'];

export const gitignoreManagedFiles = [
  {
    relativePath: '.gitignore',
    render: renderGitignore,
  },
] as const satisfies readonly ManagedFileDefinition[];

/*** Preserve repository-owned ignore rules while keeping documentation directories trackable. */
async function renderGitignore(targetDirectory: string): Promise<string> {
  const contents = await readGitignoreAsync(targetDirectory);
  const repositoryOwnedLines = contents
    .split('\n')
    .filter((line) => !TRACKED_DOCUMENTATION_PATTERNS.has(line.trim()));
  const existingPatterns = new Set(repositoryOwnedLines.map((line) => line.trim()));
  const missingToolCaches = TOOL_CACHE_PATTERNS.filter((pattern) => !existingPatterns.has(pattern));
  const hasTrailingNewline = repositoryOwnedLines.at(-1) === '';
  const lines = hasTrailingNewline ? repositoryOwnedLines.slice(0, -1) : repositoryOwnedLines;
  return [...lines, ...missingToolCaches, ...(hasTrailingNewline ? [''] : [])].join('\n');
}

/*** Use the minimal shared ignore defaults only when the repository has no ignore file. */
async function readGitignoreAsync(targetDirectory: string): Promise<string> {
  try {
    return await readFile(resolve(targetDirectory, '.gitignore'), 'utf8');
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return 'node_modules\ndist\n';
    throw error;
  }
}

/*** Check whether an unknown failure carries a Node.js error code. */
function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
