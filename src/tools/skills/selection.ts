import { isRecord } from '@ankhorage/utility/object';
import { asNonEmptyString } from '@ankhorage/utility/value';

import { readPackageManifestAsync } from '../package/readPackageManifestAsync.js';

export const BASELINE_SKILL_NAMES = [
  'ankhorage-coding-rules',
  'ankhorage-project-structure',
] as const;

export const PROFILE_SKILL_NAMES = ['zora-designer'] as const;

export type ManagedSkillName =
  (typeof BASELINE_SKILL_NAMES)[number] | (typeof PROFILE_SKILL_NAMES)[number];

const ZORA_DESIGNER_OWNER_PACKAGES = new Set([
  '@ankhorage/studio',
  '@ankhorage/templates',
  '@ankhorage/zora',
]);

const ZORA_DESIGNER_APP_DEPENDENCIES = new Set([
  '@ankhorage/expo-runtime',
  '@ankhorage/runtime',
  '@ankhorage/studio',
  '@ankhorage/templates',
]);

/*** Select baseline and profile-specific managed skills from current repository traits. */
export async function selectManagedSkillNames(
  targetDirectory: string,
): Promise<readonly ManagedSkillName[]> {
  const packageManifest =
    (await readPackageManifestAsync(
      targetDirectory,
      'package.json must contain a JSON object for managed-skill selection.',
    )) ?? {};
  return isZoraDesignerContext(packageManifest)
    ? [...BASELINE_SKILL_NAMES, ...PROFILE_SKILL_NAMES]
    : BASELINE_SKILL_NAMES;
}

/*** Identify ZORA owners and generated-app authoring repositories without explicit skill lists. */
export function isZoraDesignerContext(packageManifest: Readonly<Record<string, unknown>>): boolean {
  const packageName = asNonEmptyString(packageManifest.name);
  if (packageName !== undefined && ZORA_DESIGNER_OWNER_PACKAGES.has(packageName)) {
    return true;
  }

  const dependencies = collectDependencyNames(packageManifest);
  return (
    dependencies.has('@ankhorage/zora') &&
    [...ZORA_DESIGNER_APP_DEPENDENCIES].some((dependency) => dependencies.has(dependency))
  );
}

/*** Combine all dependency sections that describe the repository's current package context. */
function collectDependencyNames(packageManifest: Readonly<Record<string, unknown>>): Set<string> {
  const names = new Set<string>();
  const dependencySections = [
    packageManifest.dependencies,
    packageManifest.devDependencies,
    packageManifest.optionalDependencies,
    packageManifest.peerDependencies,
  ];
  for (const dependencies of dependencySections) {
    if (isRecord(dependencies)) {
      for (const dependency of Object.keys(dependencies)) {
        names.add(dependency);
      }
    }
  }
  return names;
}
