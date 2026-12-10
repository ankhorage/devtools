import { spawn } from 'node:child_process';

/*** Execute one Bun package-manager command with inherited output and exact exit handling. */
export async function runBunCommandAsync(
  args: readonly string[],
  targetDirectory: string,
): Promise<void> {
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const child = spawn('bun', [...args], { cwd: targetDirectory, stdio: 'inherit' });
    child.once('error', rejectPromise);
    child.once('exit', (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(new Error(`bun ${args.join(' ')} exited with code ${code ?? 'unknown'}.`));
    });
  });
}
