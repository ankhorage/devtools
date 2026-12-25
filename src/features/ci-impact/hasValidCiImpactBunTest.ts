import type { CiImpactBunTest } from './ciImpact.js';

/*** Accept only Bun test roots and flags whose direct execution is shell-free. */
export function hasValidCiImpactBunTest(value: unknown): value is CiImpactBunTest {
  if (typeof value !== 'object' || value === null) return false;
  const test = value as { readonly flags?: unknown; readonly roots?: unknown };
  return (
    Array.isArray(test.roots) &&
    test.roots.length > 0 &&
    test.roots.every(isSafePath) &&
    (test.flags === undefined ||
      (Array.isArray(test.flags) && test.flags.every(isSupportedBunTestFlag)))
  );
}

/*** Restrict configured Bun roots to repository-relative paths. */
function isSafePath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    !path.startsWith('/') &&
    !path.includes('..') &&
    /^(?:[a-zA-Z0-9_.@-]+\/)*[a-zA-Z0-9_.@-]+$/u.test(path)
  );
}

/*** Permit supported test controls without enabling arbitrary Bun execution options. */
function isSupportedBunTestFlag(flag: unknown): flag is string {
  return (
    typeof flag === 'string' &&
    (/^--(?:isolate|concurrent|coverage|only|randomize|todo)$/u.test(flag) ||
      /^--(?:bail|rerun-each|timeout)=\d+$/u.test(flag))
  );
}
