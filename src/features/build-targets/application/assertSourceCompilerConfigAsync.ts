import { isAbsolute, join, normalize } from 'node:path';

import type { RepositoryMetadataBuildTarget } from '@ankhorage/contracts/metadata';

/*** Validate the repository-owned source compiler config and return its normalized path. */
export async function assertSourceCompilerConfigAsync(
  targetDirectory: string,
  target: RepositoryMetadataBuildTarget,
): Promise<string | undefined> {
  if (target.sourceCompiler === undefined) return undefined;
  if (target.compilation !== 'source') {
    throw new Error(
      `Build target ${target.entry} declares a source compiler but does not use source compilation.`,
    );
  }
  const config = normalize(target.sourceCompiler.config);
  if (isAbsolute(config) || config.startsWith('..') || MANAGED_CONFIG_PATHS.includes(config)) {
    throw new Error(
      `Build target ${target.entry} references an invalid source compiler config: ${target.sourceCompiler.config}.`,
    );
  }
  if (!(await Bun.file(join(targetDirectory, config)).exists())) {
    throw new Error(
      `Build target ${target.entry} references a missing source compiler config: ${target.sourceCompiler.config}.`,
    );
  }
  return config;
}

/** Devtools-owned configuration paths that a repository-owned source compiler config must not claim. */
const MANAGED_CONFIG_PATHS: readonly string[] = [
  'tsconfig.base.json',
  'tsconfig.native.json',
  'tsconfig.web.json',
];
