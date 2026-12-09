import type { CiImpactSuite } from './ciImpact.js';

/*** Validate declared suite ownership against available scripts and restricted path patterns. */
export function hasValidCiImpactSuites(
  suites: readonly CiImpactSuite[],
  scriptMap: ReadonlyMap<string, string | undefined>,
): boolean {
  return (
    suites.length > 0 &&
    new Set(suites.map((suite) => suite.script)).size === suites.length &&
    suites.every(
      (suite) =>
        typeof scriptMap.get(suite.script) === 'string' &&
        suite.paths.length > 0 &&
        suite.paths.every(isSafePattern),
    )
  );
}

/*** Keep mapping syntax deliberately restricted to exact paths and directory descendants. */
function isSafePattern(pattern: string): boolean {
  return (
    !pattern.startsWith('/') &&
    !pattern.includes('..') &&
    /^(?:[a-zA-Z0-9_.@-]+\/)*[a-zA-Z0-9_.@*-]+$/u.test(pattern) &&
    (!pattern.includes('*') || pattern.endsWith('/**'))
  );
}
