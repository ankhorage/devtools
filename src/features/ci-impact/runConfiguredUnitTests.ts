import { execFileSync } from 'node:child_process';

import type { CiImpactBunTest, CiImpactMode } from './ciImpact.js';

/*** Run configured roots, then mandatory files that Bun's changed filter could otherwise omit. */
export function runConfiguredUnitTests(
  bunTest: CiImpactBunTest,
  mode: CiImpactMode,
  base: string,
  cwd: string,
): void {
  const { always = [], flags = [], roots } = bunTest;
  const changed = mode === 'changed' ? ['--changed=' + base] : [];
  execFileSync('bun', ['test', ...roots, ...flags, ...changed], { cwd, stdio: 'inherit' });
  if (mode !== 'changed' || always.length === 0) return;
  // The "./" prefix makes Bun treat each entry as an exact file instead of a name filter.
  const files = always.map((file) => './' + file);
  execFileSync('bun', ['test', ...files, ...flags], { cwd, stdio: 'inherit' });
}
