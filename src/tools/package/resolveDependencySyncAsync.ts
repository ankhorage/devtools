import type { ManagedFileSyncResult } from '../../features/managed-files/managedFiles.js';
import type { DevtoolsRepositoryCommandContext } from '../../types/provider-command.js';

import { planBunDependencySync, syncBunDependencies } from './syncBunDependencies.js';

/*** Plan or apply the dependency resolution refresh of a package synchronization. */
export async function resolveDependencySyncAsync(
  targetDirectory: string,
  dryRun: boolean,
  context: DevtoolsRepositoryCommandContext,
): Promise<ManagedFileSyncResult> {
  if (dryRun) return planBunDependencySync(targetDirectory);
  const syncDependencies = context.syncDependencies ?? syncBunDependencies;
  return await syncDependencies(targetDirectory);
}
