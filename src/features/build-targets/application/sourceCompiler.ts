import { isAbsolute, join, normalize } from 'node:path';

import type { RepositoryMetadataBuildTarget } from '@ankhorage/contracts/metadata';

/** Devtools-owned configuration paths that a repository-owned source compiler config must not claim. */
const MANAGED_CONFIG_PATHS: readonly string[] = [
  'tsconfig.base.json',
  'tsconfig.native.json',
  'tsconfig.web.json',
];

/*** Validate that a source compiler reference applies to `source` targets and names an existing repository-owned file. */
export async function assertSourceCompilerConfigAsync(
  targetDirectory: string,
  target: RepositoryMetadataBuildTarget,
): Promise<void> {
  if (target.sourceCompiler === undefined) return;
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
}

/*** Layer the repository-owned source compiler config over the strict base; generated options still apply last. */
export function renderExtends(target: RepositoryMetadataBuildTarget): string | readonly string[] {
  const config = target.sourceCompiler?.config;
  return config === undefined
    ? './tsconfig.base.json'
    : ['./tsconfig.base.json', `./${normalize(config)}`];
}
