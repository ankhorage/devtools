import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import { isPublicPublishingPackage } from './isPublicPublishingPackage.js';

const LEGACY_CHANGESETS_SCRIPT_NAMES = ['changeset', 'changeset:status', 'version-packages'];

/*** Determine whether a repository participates in canonical Changesets synchronization. */
export function isChangesetsEnabled(
  manifest: Record<string, unknown>,
  changesetsConfigExists: boolean,
): boolean {
  const scripts = toRecord(manifest.scripts);
  return (
    changesetsConfigExists ||
    isPublicPublishingPackage(manifest) ||
    [
      ...Object.keys(REPOSITORY_RULE_METADATA.changesets.packageScripts),
      ...LEGACY_CHANGESETS_SCRIPT_NAMES,
    ].some((scriptName) => Object.hasOwn(scripts, scriptName))
  );
}

/*** Narrow an unknown JSON-like value to a non-array record. */
function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {};
}
