import type { CiImpactConfiguration, CiImpactSuite } from './ciImpact.js';
import { hasValidCiImpactBunTest } from './hasValidCiImpactBunTest.js';

/*** Reject malformed package metadata before it can become a scoped ownership declaration. */
export function parseCiImpactConfiguration(value: unknown): CiImpactConfiguration | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { complete, suites, unit } = value as {
    readonly complete?: unknown;
    readonly suites?: unknown;
    readonly unit?: unknown;
  };
  if (
    (suites !== undefined && (!Array.isArray(suites) || !suites.every(isCiImpactSuite))) ||
    (unit !== undefined && !hasValidCiImpactBunTest(unit))
  ) {
    return undefined;
  }
  if (suites === undefined && unit === undefined) return undefined;
  return {
    complete: typeof complete === 'object' && complete !== null ? complete : undefined,
    suites,
    unit,
  };
}

/*** Validate untrusted JSON suite data before constructing the typed configuration. */
function isCiImpactSuite(value: unknown): value is CiImpactSuite {
  if (typeof value !== 'object' || value === null) return false;
  const suite = value as {
    readonly kind?: unknown;
    readonly paths?: unknown;
    readonly script?: unknown;
  };
  return (
    (suite.kind === 'e2e' || suite.kind === 'smoke') &&
    typeof suite.script === 'string' &&
    Array.isArray(suite.paths) &&
    suite.paths.every((path) => typeof path === 'string')
  );
}
