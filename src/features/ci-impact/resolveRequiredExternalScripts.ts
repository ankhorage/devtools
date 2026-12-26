import { isRecord } from '@ankhorage/utility/object';

/*** Read every suite declared as externally executed and refuse declarations nobody can verify. */
export function resolveRequiredExternalScripts(manifest: unknown): readonly string[] {
  if (!isRecord(manifest) || !isRecord(manifest.ankh) || !isRecord(manifest.ankh.ciImpact)) {
    return [];
  }
  const { suites } = manifest.ankh.ciImpact;
  if (suites === undefined) return [];
  if (!Array.isArray(suites)) throw new Error('ankh.ciImpact.suites must be an array.');
  const scripts = isRecord(manifest.scripts) ? manifest.scripts : {};
  const external = suites.filter(
    (suite: unknown) =>
      !isRecord(suite) || (suite.execution !== undefined && suite.execution !== 'managed'),
  );
  return [
    ...new Set(
      external.map((suite: unknown) => {
        if (
          !isRecord(suite) ||
          suite.execution !== 'external' ||
          typeof suite.script !== 'string' ||
          typeof scripts[suite.script] !== 'string'
        ) {
          throw new Error(
            'Invalid external suite declaration: ' +
              JSON.stringify(suite) +
              '. Each needs execution "external" and a declared package script.',
          );
        }
        return suite.script;
      }),
    ),
  ];
}
