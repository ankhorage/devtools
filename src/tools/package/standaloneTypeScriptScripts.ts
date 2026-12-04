import { isRecord } from '@ankhorage/utility/object';

const scripts = {
  build: 'tsc -p tsconfig.build.json',
  docs: 'paradox',
  test: 'bun test',
  typecheck: 'tsc --noEmit -p tsconfig.json',
} as const;

/*** Add missing executable scripts for an existing standalone TypeScript source layout. */
export function applyStandaloneTypeScriptScripts(
  manifest: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...manifest,
    scripts: { ...scripts, ...(isRecord(manifest.scripts) ? manifest.scripts : {}) },
  };
}

/*** Check whether a standalone TypeScript package has every required script. */
export function hasStandaloneTypeScriptScripts(manifest: Record<string, unknown>): boolean {
  const manifestScripts = isRecord(manifest.scripts) ? manifest.scripts : {};
  return Object.entries(scripts).every(
    ([name, command]) =>
      manifestScripts[name] === command || typeof manifestScripts[name] === 'string',
  );
}
