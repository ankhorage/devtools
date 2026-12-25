import type { CiImpactSuite } from './ciImpact.js';

/*** Validate declared suite ownership, execution and restricted path patterns. */
export function hasValidCiImpactSuites(
  suites: readonly CiImpactSuite[],
  scriptMap: ReadonlyMap<string, string | undefined>,
  declared: readonly CiImpactSuite[] = suites,
): boolean {
  return (
    suites.length > 0 &&
    new Set(suites.map((suite) => suite.script)).size === suites.length &&
    suites.every(
      (suite) =>
        typeof scriptMap.get(suite.script) === 'string' &&
        suite.paths.length > 0 &&
        suite.paths.every(isSafePattern) &&
        hasUnambiguousExecution(suite, declared),
    )
  );
}

/*** Reject unknown execution values and externally owned scripts that are declared twice. */
function hasUnambiguousExecution(
  suite: CiImpactSuite,
  declared: readonly CiImpactSuite[],
): boolean {
  const execution: unknown = suite.execution;
  if (execution !== undefined && execution !== 'managed' && execution !== 'external') return false;
  const declarations = declared.filter((other) => other.script === suite.script);
  return declarations.length === 1 || declarations.every((other) => other.execution !== 'external');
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
