import { materializeApplicationStarterAsync } from '../../../features/repository-bootstrap/materializeApplicationStarterAsync.js';
import { readPackageManifestAsync } from '../../../tools/package/readPackageManifestAsync.js';
import type { ApplicationBootstrapInput } from './resolveApplicationBootstrap.js';

/*** Materialize a selected application only for non-dry-run fresh-project invocations. */
export async function materializeBootstrapApplicationAsync(
  input: Readonly<{
    application: ApplicationBootstrapInput | undefined;
    dryRun: boolean;
    target: string;
  }>,
  existing: Record<string, unknown> | undefined,
  writeStdout: (text: string) => void,
): Promise<Readonly<{ existing: Record<string, unknown> | undefined; files: readonly string[] }>> {
  if (existing !== undefined || input.application === undefined || input.dryRun)
    return { existing, files: [] };
  const files = await materializeApplicationStarterAsync({
    ...input.application,
    targetDirectory: input.target,
  });
  for (const file of files) writeStdout(`${file} created by Projects\n`);
  return { existing: await readPackageManifestAsync(input.target), files };
}
