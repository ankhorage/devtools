import { execFileSync } from 'node:child_process';

import type { CiImpactKind, CiImpactPlan } from './ciImpact.js';
import { runConfiguredUnitTests } from './runConfiguredUnitTests.js';

/*** Execute an already saved CI plan's managed scripts without shell interpolation. */
export function runCiImpactPlan(
  plan: CiImpactPlan,
  kind: 'unit' | CiImpactKind,
  cwd: string,
): void {
  const selection = kind === 'unit' ? plan.unit : kind === 'e2e' ? plan.e2e : plan.smoke;
  if (selection.mode === 'skip') return;
  if (kind === 'unit' && selection.bunTest !== undefined) {
    runConfiguredUnitTests(selection.bunTest, selection.mode, plan.base, cwd);
    return;
  }
  if (kind === 'unit' && selection.mode === 'changed') {
    execFileSync('bun', ['test', '--changed=' + plan.base], { cwd, stdio: 'inherit' });
    return;
  }
  for (const script of selection.scripts) {
    if (selection.externalScripts?.includes(script) === true) continue;
    execFileSync('bun', ['run', script], { cwd, stdio: 'inherit' });
  }
}
