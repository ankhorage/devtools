import { spawn } from 'node:child_process';

import { readCurrentDoctorVersion } from '../../tools/workflows/readCurrentDoctorVersion.js';

/*** Materialize and validate a standalone package before an optional initial Git publication. */
export async function runBootstrapScriptsAsync(
  targetDirectory: string,
  application = false,
): Promise<void> {
  for (const script of [
    ...(application ? [] : ['docs']),
    'devtools:format:apply',
    'build',
    'typecheck',
    'test',
    'devtools:lint:check',
    'devtools:knip:check',
    'devtools:format:check',
  ]) {
    await runBunScriptAsync(targetDirectory, script);
  }
  await runCanonicalValidationAsync(targetDirectory, [
    './node_modules/.bin/ankhorage-repository',
    'package',
    'status',
    '.',
  ]);
  await runCanonicalValidationAsync(targetDirectory, [
    'x',
    `@ankhorage/doctor@${readCurrentDoctorVersion()}`,
    'validate',
    '.',
    '--enforce-repository-metadata',
  ]);
}

/*** Run one package script and preserve its direct output and failure status. */
async function runBunScriptAsync(targetDirectory: string, script: string): Promise<void> {
  await runBunCommandAsync(targetDirectory, ['run', script], `bun run ${script}`);
}

/*** Run a canonical package-provided validation command without trusting an authored script alias. */
async function runCanonicalValidationAsync(
  targetDirectory: string,
  command: readonly string[],
): Promise<void> {
  await runBunCommandAsync(targetDirectory, command, `bun ${command.join(' ')}`);
}

/*** Run one Bun command and preserve its direct output and failure status. */
async function runBunCommandAsync(
  targetDirectory: string,
  command: readonly string[],
  displayCommand: string,
): Promise<void> {
  const exitCode = await new Promise<number>((resolveResult, rejectResult) => {
    const child = spawn('bun', command, { cwd: targetDirectory, stdio: 'inherit' });
    child.on('error', rejectResult);
    child.on('exit', (code, signal) => {
      if (signal !== null) {
        rejectResult(new Error(`${displayCommand} exited with signal ${signal}.`));
        return;
      }
      resolveResult(code ?? 1);
    });
  });
  if (exitCode !== 0) throw new Error(`${displayCommand} exited with code ${exitCode}.`);
}
