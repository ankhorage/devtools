import type { CiImpactConfiguration, CiImpactKind, CiImpactSuite } from './ciImpact.js';
import { hasValidCiImpactSuites } from './hasValidCiImpactSuites.js';

/*** Decide whether a family's mapping is trustworthy and which scripts external jobs own. */
export function resolveSuiteExecution(
  kind: CiImpactKind,
  suites: readonly CiImpactSuite[],
  defaults: readonly string[],
  scriptMap: ReadonlyMap<string, string | undefined>,
  configuration: CiImpactConfiguration | undefined,
): SuiteExecution {
  const completeMapping =
    (kind === 'e2e' ? configuration?.complete?.e2e : configuration?.complete?.smoke) === true &&
    hasValidCiImpactSuites(suites, scriptMap, configuration?.suites);
  // Only a trustworthy, exhaustive mapping may move execution out of the managed job.
  const externalScripts = completeMapping
    ? suites.filter((suite) => suite.execution === 'external').map((suite) => suite.script)
    : [];
  const declaredScripts = suites
    .map((suite) => suite.script)
    .filter((script) => scriptMap.get(script) !== undefined);
  if (externalScripts.length === 0) {
    const fallbackScripts = defaults.length > 0 ? defaults : declaredScripts;
    return { completeMapping, delegation: {}, fallbackScripts };
  }
  // A delegating family replaces its aggregate script, which could run external suites again.
  const standalone = defaults.filter((name) => name === 'test:standalone');
  return {
    completeMapping,
    delegation: { externalScripts },
    fallbackScripts: [...new Set([...declaredScripts, ...standalone])],
  };
}

interface SuiteExecution {
  readonly completeMapping: boolean;
  readonly delegation: { readonly externalScripts?: readonly string[] };
  readonly fallbackScripts: readonly string[];
}
