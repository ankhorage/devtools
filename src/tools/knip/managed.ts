import { access, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { ManagedFileDefinition } from '../../features/managed-files/managedFiles.js';

/*** Create the shared Knip starter with entrypoints appropriate to the selected package profile. */
export function getKnipManagedFiles(standaloneBootstrap = false): readonly ManagedFileDefinition[] {
  const options = `{
  entry: ['src/index.ts', 'eslint.config.mjs', '.prettierrc.js', 'paradox.config.json'],
}`;
  return [
    {
      relativePath: 'knip.config.ts',
      mode: 'create-only',
      render: async (targetDirectory) =>
        renderKnipConfig(
          standaloneBootstrap,
          await isExpoApplicationAsync(targetDirectory),
          await hasGeneratedRuntimeAsync(targetDirectory),
          await hasStarterInfrastructureAsync(targetDirectory),
          options,
        ),
    },
  ];
}

/*** Render the managed Knip starter for package or Expo application ownership. */
function renderKnipConfig(
  standaloneBootstrap: boolean,
  expoApplication: boolean,
  generatedRuntime: boolean,
  starterInfrastructure: boolean,
  options: string,
): string {
  const configuration =
    generatedRuntime && starterInfrastructure
      ? "{ ignoreDependencies: [/^@ankhorage\\/infra-/], ignoreFiles: ['src/generated/**'] }"
      : generatedRuntime
        ? "{ ignoreFiles: ['src/generated/**'] }"
        : expoApplication && starterInfrastructure
          ? "{ ignoreDependencies: ['expo-updates', /^@ankhorage\\/infra-/] }"
          : expoApplication
            ? "{ ignoreDependencies: ['expo-updates'] }"
            : standaloneBootstrap
              ? options
              : '';
  return `import { createKnipConfig } from '@ankhorage/devtools/knip';

export default createKnipConfig(${configuration});
`;
}

/*** Report whether the generated manifest declares Infra-owned provider packages. */
async function hasStarterInfrastructureAsync(targetDirectory: string): Promise<boolean> {
  try {
    const manifest = JSON.parse(
      await readFile(resolve(targetDirectory, 'package.json'), 'utf8'),
    ) as {
      dependencies?: unknown;
    };
    return (
      typeof manifest.dependencies === 'object' &&
      manifest.dependencies !== null &&
      Object.keys(manifest.dependencies).some((name) => name.startsWith('@ankhorage/infra-'))
    );
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

/*** Report whether the application contains Runtime-owned generated source files. */
async function hasGeneratedRuntimeAsync(targetDirectory: string): Promise<boolean> {
  try {
    await access(resolve(targetDirectory, 'src/generated'));
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

/*** Identify generated Expo applications from the canonical package entrypoint. */
async function isExpoApplicationAsync(targetDirectory: string): Promise<boolean> {
  try {
    const manifest = JSON.parse(
      await readFile(resolve(targetDirectory, 'package.json'), 'utf8'),
    ) as {
      main?: unknown;
    };
    return manifest.main === 'expo-router/entry';
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}
