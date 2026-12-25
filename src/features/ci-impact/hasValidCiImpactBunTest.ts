import type { CiImpactBunTest } from './ciImpact.js';

/*** Accept only Bun test roots and flags whose direct execution is shell-free. */
export function hasValidCiImpactBunTest(value: unknown): value is CiImpactBunTest {
  if (typeof value !== 'object' || value === null) return false;
  const test = value as {
    readonly always?: unknown;
    readonly flags?: unknown;
    readonly roots?: unknown;
  };
  const { roots } = test;
  return (
    Array.isArray(roots) &&
    roots.length > 0 &&
    roots.every(isSafePath) &&
    (test.always === undefined ||
      (Array.isArray(test.always) && test.always.every((file) => isRootedTestFile(file, roots)))) &&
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

/*** Require an explicit Bun test file that full runs already cover through a configured root. */
function isRootedTestFile(file: unknown, roots: readonly string[]): boolean {
  return (
    isSafePath(file) &&
    /[._](?:test|spec)\.(?:[cm]?[jt]s|[jt]sx)$/u.test(file) &&
    roots.some((root) => root === '.' || file === root || file.startsWith(root + '/'))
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
