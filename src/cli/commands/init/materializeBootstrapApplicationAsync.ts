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
  const materialized = await materializeApplicationStarterAsync({
    ...input.application,
    targetDirectory: input.target,
  });
  for (const file of materialized.files) writeStdout(`${file} created by its owner\n`);
  return {
    existing: mergeStarterDependencies(
      await readPackageManifestAsync(input.target),
      materialized.packageDependencies,
    ),
    files: materialized.files,
  };
}

/*** Apply exact Infra-owned provider identities through the generated package manifest boundary. */
function mergeStarterDependencies(
  manifest: Record<string, unknown> | undefined,
  packageDependencies: readonly { readonly name: string; readonly version: string }[],
): Record<string, unknown> | undefined {
  if (manifest === undefined || packageDependencies.length === 0) return manifest;
  const dependencies =
    typeof manifest.dependencies === 'object' && manifest.dependencies !== null
      ? manifest.dependencies
      : {};
  return {
    ...manifest,
    dependencies: {
      ...dependencies,
      ...Object.fromEntries(packageDependencies.map(({ name, version }) => [name, version])),
    },
  };
}
