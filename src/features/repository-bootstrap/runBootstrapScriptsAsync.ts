import { spawn } from 'node:child_process';

/*** Generate documentation and format a materialized standalone package in canonical order. */
export async function runBootstrapScriptsAsync(targetDirectory: string): Promise<void> {
  for (const script of ['docs', 'format']) {
    await runBunScriptAsync(targetDirectory, script);
  }
}

/*** Run one package script and preserve its direct output and failure status. */
async function runBunScriptAsync(targetDirectory: string, script: string): Promise<void> {
  const exitCode = await new Promise<number>((resolveResult, rejectResult) => {
    const child = spawn('bun', ['run', script], { cwd: targetDirectory, stdio: 'inherit' });
    child.on('error', rejectResult);
    child.on('exit', (code, signal) => {
      if (signal !== null) {
        rejectResult(new Error(`bun run ${script} exited with signal ${signal}.`));
        return;
      }
      resolveResult(code ?? 1);
    });
  });
  if (exitCode !== 0) throw new Error(`bun run ${script} exited with code ${exitCode}.`);
}
