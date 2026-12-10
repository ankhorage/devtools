import type { DevtoolsRepositoryCommandContext } from '../types/provider-command.js';

/*** Bind the command's existing output and working-directory ports to the current process. */
export function createCliProcessContext(): DevtoolsRepositoryCommandContext {
  return {
    cwd: process.cwd(),
    writeStdout: (text) => process.stdout.write(text),
    writeStderr: (text) => process.stderr.write(text),
  };
}
