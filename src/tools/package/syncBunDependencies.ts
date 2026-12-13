import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import type { ManagedFileSyncResult } from '../../features/managed-files/managedFiles.js';

import { refreshAnkhorageBunResolutionsAsync } from './refreshAnkhorageBunResolutionsAsync.js';
import { runBunCommandAsync } from './runBunCommandAsync.js';

export function planBunDependencySync(targetDirectory: string): ManagedFileSyncResult {
  return {
    action: existsSync(resolve(targetDirectory, 'bun.lock')) ? 'would-update' : 'would-create',
    relativePath: 'bun.lock',
  };
}

export async function syncBunDependencies(targetDirectory: string): Promise<ManagedFileSyncResult> {
  const existed = existsSync(resolve(targetDirectory, 'bun.lock'));
  await refreshAnkhorageBunResolutionsAsync(targetDirectory);
  await runBunCommandAsync(['install'], targetDirectory);

  return {
    action: existed ? 'updated' : 'created',
    relativePath: 'bun.lock',
  };
}
