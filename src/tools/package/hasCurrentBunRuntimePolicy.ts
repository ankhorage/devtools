import { isRecord } from '@ankhorage/utility/object';

import type { BunRuntimePolicy } from '../../policy/resolveBunRuntimePolicyAsync.js';

/*** Check the Bun package manager and Bun type dependency contract. */
export function hasCurrentBunRuntimePolicy(
  manifest: Record<string, unknown>,
  bunPolicy: BunRuntimePolicy,
): boolean {
  const devDependencies = isRecord(manifest.devDependencies) ? manifest.devDependencies : {};
  return (
    manifest.packageManager === bunPolicy.packageManager &&
    devDependencies['@types/bun'] === bunPolicy.typesRange
  );
}
