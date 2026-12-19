import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

/*** Apply the Rules-owned Bun runtime contract to one package manifest. */
export function applyBunRuntimePolicy(manifest: Record<string, unknown>): Record<string, unknown> {
  const devDependencies = insertPropertyBefore(
    toRecord(manifest.devDependencies),
    '@types/bun',
    REPOSITORY_RULE_METADATA.runtime.bun.typesRange,
    'typescript',
  );

  return insertPropertyBefore(
    {
      ...manifest,
      devDependencies,
    },
    'packageManager',
    REPOSITORY_RULE_METADATA.runtime.bun.packageManager,
    'main',
  );
}

/*** Narrow an unknown JSON-like value to a non-array record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/*** Copy a JSON-like value to a mutable record or return an empty record. */
function toRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? { ...value } : {};
}

/*** Insert or replace a manifest property immediately before a canonical successor when present. */
function insertPropertyBefore(
  record: Record<string, unknown>,
  property: string,
  value: unknown,
  successor: string,
): Record<string, unknown> {
  const entries = Object.entries(record).filter(([key]) => key !== property);
  const successorIndex = entries.findIndex(([key]) => key === successor);
  if (successorIndex === -1) return Object.fromEntries([...entries, [property, value]]);
  return Object.fromEntries([
    ...entries.slice(0, successorIndex),
    [property, value],
    ...entries.slice(successorIndex),
  ]);
}
