import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';
import { isRecord, readOwnProperty } from '@ankhorage/utility/object';

const defaults = {
  build: 'tsc -p tsconfig.build.json',
  doctor: 'bunx @ankhorage/doctor@0.15.29 validate . --enforce-repository-metadata',
  typecheck: 'tsc --noEmit -p tsconfig.json',
  test: 'bun test',
  docs: 'paradox',
  status: 'ankhorage-repository package status',
} as const;
const applicationDefaults = {
  build: 'expo export --platform web',
  start: 'expo start',
  test: 'bun test --pass-with-no-tests',
  typecheck: 'tsc --noEmit -p tsconfig.json',
} as const;

/*** Plan manifest additions for a standalone package using explicit bootstrap identity inputs. */
export function planBootstrapManifest(
  manifest: Record<string, unknown>,
  toolchain: Record<string, unknown>,
  identity: Record<string, unknown> = {},
): Record<string, unknown> {
  const policy = REPOSITORY_RULE_METADATA.publicPackage;
  const authored = { ...identity, ...manifest };
  if (authored.private === true) {
    return planPrivateManifest(authored, toolchain);
  }
  if (
    !isRecord(authored.publishConfig) ||
    authored.publishConfig.access !== policy.publishAccess.value
  ) {
    throw new Error(
      'Set publishConfig.access to public explicitly to initialize a publishable package.',
    );
  }

  const scripts = isRecord(authored.scripts) ? authored.scripts : {};
  const dependencies = isRecord(authored.dependencies) ? authored.dependencies : {};
  const devDependencies = isRecord(authored.devDependencies) ? authored.devDependencies : {};
  const planned = {
    type: policy.packageType.value,
    ...(scripts.build === undefined
      ? {
          files: ['dist'],
          exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
        }
      : {}),
    ...authored,
  };
  assertAuthoredFields(planned);
  if (
    (authored.type !== undefined && authored.type !== policy.packageType.value) ||
    authored.workspaces !== undefined
  ) {
    throw new Error('Initialization supports standalone Node ESM TypeScript packages.');
  }

  return {
    ...planned,
    scripts: { ...defaultBootstrapScripts(authored), ...scripts },
    devDependencies: {
      ...missingToolchain(toolchain, dependencies, devDependencies),
      ...devDependencies,
    },
  };
}

/*** Select absent standalone compiler and documentation dependencies from the released toolchain. */
function missingToolchain(
  toolchain: Record<string, unknown>,
  dependencies: Record<string, unknown>,
  devDependencies: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(toolchain).filter(
      ([name]) =>
        ['typescript', '@types/node', '@ankhorage/paradox'].includes(name) &&
        readOwnProperty(dependencies, name) === undefined &&
        readOwnProperty(devDependencies, name) === undefined,
    ),
  );
}

/*** Preserve private package publication intent while applying deterministic standalone defaults. */
function planPrivateManifest(
  manifest: Record<string, unknown>,
  toolchain: Record<string, unknown>,
): Record<string, unknown> {
  const scripts = isRecord(manifest.scripts) ? manifest.scripts : {};
  const devDependencies = isRecord(manifest.devDependencies) ? manifest.devDependencies : {};
  return {
    type: REPOSITORY_RULE_METADATA.publicPackage.packageType.value,
    ...manifest,
    scripts: { ...defaultBootstrapScripts(manifest), ...scripts },
    devDependencies: {
      ...Object.fromEntries(
        Object.entries(toolchain).filter(([name]) =>
          applicationManifest(manifest)
            ? ['typescript', '@types/node'].includes(name)
            : ['typescript', '@types/node', '@ankhorage/paradox'].includes(name),
        ),
      ),
      ...devDependencies,
    },
  };
}

/*** Select native Expo application commands without applying package-only documentation defaults. */
function defaultBootstrapScripts(manifest: Record<string, unknown>): Record<string, string> {
  return applicationManifest(manifest) ? applicationDefaults : defaults;
}

/*** Identify the generated Expo manifest shape that owns native application commands. */
function applicationManifest(manifest: Record<string, unknown>): boolean {
  return manifest.main === 'expo-router/entry';
}

/*** Report absent owner inputs using the Rules-owned field list. */
function assertAuthoredFields(planned: Record<string, unknown>): void {
  const missing = REPOSITORY_RULE_METADATA.publicPackage.requiredFields.filter(({ name }) => {
    const value = Object.entries(planned).find(([key]) => key === name)?.[1];
    return value === undefined || value === '';
  });
  if (missing.length > 0) {
    throw new Error(
      `Supply authored package.json fields: ${missing.map(({ name }) => name).join(', ')}.`,
    );
  }
}
