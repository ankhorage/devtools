import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { isRecord } from '@ankhorage/utility/object';

import {
  resolveManagedTargetDirectory,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';
import { bootstrapFiles } from '../../features/repository-bootstrap/bootstrapFiles.js';
import { initializeBootstrapChangesetsAsync } from '../../features/repository-bootstrap/initializeBootstrapChangesetsAsync.js';
import { planBootstrapManifest } from '../../features/repository-bootstrap/planBootstrapManifest.js';
import { publishBootstrapRepositoryAsync } from '../../features/repository-bootstrap/publishBootstrapRepositoryAsync.js';
import {
  type BootstrapReleaseProfile,
  resolveBootstrapReleaseProfile,
} from '../../features/repository-bootstrap/resolveBootstrapReleaseProfile.js';
import { runBootstrapScriptsAsync } from '../../features/repository-bootstrap/runBootstrapScriptsAsync.js';
import { runRepositoryMetadataCommandAsync } from '../../features/repository-metadata/application/runRepositoryMetadataCommandAsync.js';
import { readCurrentDevtoolsVersion } from '../../tools/package/index.js';
import { readPackageManifestAsync } from '../../tools/package/readPackageManifestAsync.js';
import type { DevtoolsRepositoryCommandContext } from '../../types/provider-command.js';
import { findDevtoolsCommandByPath } from '../commands.js';
import { runRepositoryCommand } from '../runRepositoryCommand.js';

import { applyFreshBootstrapDefaults } from './init/applyFreshBootstrapDefaults.js';
import { collectBootstrapInputsAsync } from './init/collectBootstrapInputsAsync.js';
import {
  createBootstrapManifest,
  readBootstrapLicenseInputsAsync,
  requiredBootstrapString,
} from './init/createBootstrapManifest.js';
import { materializeBootstrapApplicationAsync } from './init/materializeBootstrapApplicationAsync.js';
import { renderInitHelp } from './init/renderInitHelp.js';
import {
  type ApplicationBootstrapInput,
  resolveApplicationBootstrap,
  resolveBootstrapProjectType,
} from './init/resolveApplicationBootstrap.js';

interface BootstrapArguments {
  readonly application: ApplicationBootstrapInput | undefined;
  readonly baseBranch: string;
  readonly dryRun: boolean;
  readonly licenseText: string | undefined;
  readonly manifest: Record<string, unknown>;
  readonly metadata: readonly string[];
  readonly publishInitialGit: boolean;
  readonly reconcileGitHub: boolean;
  readonly releaseProfile: BootstrapReleaseProfile | undefined;
  readonly repository: string | undefined;
  readonly target: string;
  readonly visibility: 'private' | 'public' | undefined;
}
interface InitDependencies {
  readonly publishBootstrapRepositoryAsync?: typeof publishBootstrapRepositoryAsync;
  readonly runBootstrapScriptsAsync?: typeof runBootstrapScriptsAsync;
  readonly runRepositoryCommand?: typeof runRepositoryCommand;
  readonly runRepositoryMetadataCommandAsync?: typeof runRepositoryMetadataCommandAsync;
}
const bootstrapOptions = {
  'application-target': { type: 'string' },
  'base-branch': { type: 'string' },
  'copyright-owner': { type: 'string' },
  description: { type: 'string' },
  'dry-run': { type: 'boolean' },
  'github-visibility': { type: 'string' },
  help: { short: 'h', type: 'boolean' },
  homepage: { type: 'string' },
  'infrastructure-config': { type: 'string' },
  keywords: { type: 'string' },
  kind: { type: 'string' },
  license: { type: 'string' },
  'license-file': { type: 'string' },
  name: { type: 'string' },
  'project-type': { type: 'string' },
  'publish-initial-git': { type: 'boolean' },
  purpose: { type: 'string' },
  'reconcile-github': { type: 'boolean' },
  'release-profile': { type: 'string' },
  repository: { type: 'string' },
  summary: { type: 'string' },
  title: { type: 'string' },
  'ui-framework': { type: 'string' },
  version: { type: 'string' },
} as const;
/*** Initialize an empty or sparse directory through the canonical Sync reconciliation path. */
export async function init(
  argv: readonly string[],
  context: DevtoolsRepositoryCommandContext,
  dependencies: InitDependencies = {},
): Promise<{ readonly exitCode: number }> {
  try {
    if (parseBootstrapOptions(argv).values.help === true) {
      context.writeStdout(renderInitHelp());
      return { exitCode: 0 };
    }
    const input = await parseBootstrapArgumentsAsync(argv, context.cwd);
    return await runBootstrapAsync(input, context, resolveInitOperations(dependencies));
  } catch (error) {
    context.writeStderr(`${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}

/*** Run the validated bootstrap mutation sequence only after input planning succeeds. */
async function runBootstrapAsync(
  input: BootstrapArguments,
  context: DevtoolsRepositoryCommandContext,
  operations: ReturnType<typeof resolveInitOperations>,
): Promise<{ readonly exitCode: number }> {
  const materialized = await materializeBootstrapApplicationAsync(
    input,
    await readPackageManifestAsync(input.target),
    (text) => context.writeStdout(text),
  );
  const planned = planBootstrapManifest(
    applicationManifest(materialized.existing, input),
    await readBootstrapToolchainAsync(),
    input.application === undefined ? input.manifest : {},
  );
  await initializeFilesAsync(input.target, input, context);
  await writeBootstrapManifestAsync(input, materialized.existing, planned);
  const options = input.dryRun ? ['--dry-run'] : [];
  const metadata = await operations.runRepositoryMetadataCommandAsync(
    'init',
    [input.target, ...input.metadata, ...options],
    context,
  );
  const sync = findDevtoolsCommandByPath(['sync']);
  if (sync?.kind !== 'repository') throw new Error('The managed sync command is unavailable.');
  const result = await operations.runRepositoryCommand(sync, [input.target, ...options], {
    ...context,
    bootstrap: true,
  });
  if (result.exitCode !== 0 || metadata.exitCode !== 0) return { exitCode: 1 };
  if (!input.dryRun)
    await operations.runBootstrapScriptsAsync(input.target, input.application !== undefined);
  await operations.publishBootstrapRepositoryAsync({
    baseBranch: input.baseBranch,
    dryRun: input.dryRun,
    manifest: planned,
    ownerGeneratedFiles: materialized.files,
    publishInitialGit: input.publishInitialGit,
    reconcileGitHub: input.reconcileGitHub,
    repository: input.repository,
    target: input.target,
    visibility: input.visibility,
  });
  return { exitCode: 0 };
}

/*** Write the planned manifest only when bootstrap owns a changed non-dry-run manifest. */
async function writeBootstrapManifestAsync(
  input: BootstrapArguments,
  existing: Record<string, unknown> | undefined,
  planned: Record<string, unknown>,
): Promise<void> {
  if (input.dryRun || JSON.stringify(existing) === JSON.stringify(planned)) return;
  await mkdir(input.target, { recursive: true });
  await writeFile(join(input.target, 'package.json'), `${JSON.stringify(planned, null, 2)}\n`);
}
/*** Resolve bootstrap operations outside the command's validation flow. */
function resolveInitOperations(dependencies: InitDependencies) {
  return {
    publishBootstrapRepositoryAsync:
      dependencies.publishBootstrapRepositoryAsync ?? publishBootstrapRepositoryAsync,
    runBootstrapScriptsAsync: dependencies.runBootstrapScriptsAsync ?? runBootstrapScriptsAsync,
    runRepositoryCommand: dependencies.runRepositoryCommand ?? runRepositoryCommand,
    runRepositoryMetadataCommandAsync:
      dependencies.runRepositoryMetadataCommandAsync ?? runRepositoryMetadataCommandAsync,
  };
}

/*** Construct the immutable bootstrap plan after every fresh-project invariant is validated. */
async function createBootstrapArgumentsAsync(
  input: Record<string, boolean | string | undefined>,
  target: string,
  existing: Record<string, unknown> | undefined,
): Promise<BootstrapArguments> {
  const collected = existing === undefined ? applyFreshBootstrapDefaults(input) : input;
  const application = resolveApplicationBootstrap(collected, existing === undefined);
  if (existing === undefined) {
    requiredBootstrapString(collected.title, '--title');
    requiredBootstrapString(collected.kind, '--kind');
    requiredBootstrapString(collected.summary, '--summary');
    requiredBootstrapString(collected.purpose, '--purpose');
  }
  return {
    application,
    baseBranch: stringValue(collected['base-branch']) ?? 'main',
    dryRun: collected['dry-run'] === true,
    licenseText: await readBootstrapLicenseInputsAsync(
      target,
      stringValue(collected.license),
      stringValue(collected['license-file']),
      stringValue(collected['copyright-owner']),
    ),
    manifest:
      existing === undefined
        ? createBootstrapManifest(
            collected,
            resolveBootstrapProjectType(collected),
            resolveBootstrapReleaseProfile(stringValue(collected['release-profile'])),
          )
        : {},
    metadata: metadataArguments(collected),
    publishInitialGit: collected['publish-initial-git'] === true,
    reconcileGitHub: collected['reconcile-github'] === true,
    releaseProfile: resolveOptionalReleaseProfile(
      stringValue(collected['release-profile']),
      existing === undefined,
    ),
    repository: stringValue(collected.repository),
    target,
    visibility: parseGitHubVisibility(stringValue(collected['github-visibility'])),
  };
}
/*** Parse the documented init options without applying any bootstrap behavior. */
function parseBootstrapOptions(argv: readonly string[]) {
  return parseArgs({ allowPositionals: true, args: [...argv], options: bootstrapOptions });
}

/*** Parse explicit non-interactive identity inputs before creating project files. */
async function parseBootstrapArgumentsAsync(
  argv: readonly string[],
  cwd: string,
): Promise<BootstrapArguments> {
  const { positionals, values } = parseBootstrapOptions(argv);
  if (positionals.length > 1) throw new Error('Only one target path may be provided.');
  const target = await resolveManagedTargetDirectory(cwd, positionals[0]);
  const existing = await readPackageManifestAsync(target);
  const collected =
    existing === undefined ? await collectBootstrapInputsAsync(values, target) : values;
  return await createBootstrapArgumentsAsync(collected, target, existing);
}

/*** Keep owner-generated application manifest fields while applying explicit bootstrap identity. */
function applicationManifest(
  existing: Record<string, unknown> | undefined,
  input: BootstrapArguments,
): Record<string, unknown> {
  if (input.application === undefined) return existing ?? {};
  if (existing === undefined) return input.manifest;
  return {
    ...existing,
    ...input.manifest,
    dependencies: existing.dependencies,
    devDependencies: existing.devDependencies,
    scripts: existing.scripts,
  };
}

/*** Retain only string-valued command inputs at text-only boundaries. */
function stringValue(value: boolean | string | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
/*** Require a release profile for fresh packages while preserving existing release choices by default. */
function resolveOptionalReleaseProfile(
  value: string | undefined,
  required: boolean,
): BootstrapReleaseProfile | undefined {
  if (value === undefined && !required) return undefined;
  return resolveBootstrapReleaseProfile(value);
}

/*** Forward explicit authored metadata to the canonical metadata initializer. */
function metadataArguments(
  values: Record<string, boolean | string | undefined>,
): readonly string[] {
  return Object.entries({
    '--kind': values.kind,
    '--purpose': values.purpose,
    '--summary': values.summary,
    '--title': values.title,
  }).flatMap(([flag, value]) => (typeof value === 'string' ? [flag, value] : []));
}

/*** Create deterministic standalone files and Changesets configuration without overwriting authored files. */
async function initializeFilesAsync(
  target: string,
  input: BootstrapArguments,
  context: DevtoolsRepositoryCommandContext,
): Promise<void> {
  const files =
    input.licenseText === undefined
      ? input.application === undefined
        ? bootstrapFiles
        : []
      : [
          ...(input.application === undefined ? bootstrapFiles : []),
          { contents: input.licenseText, mode: 'create-only' as const, relativePath: 'LICENSE' },
        ];
  const results = await syncManagedFiles(target, files, { dryRun: input.dryRun });
  const changesets = await initializeBootstrapChangesetsAsync(
    target,
    input.baseBranch,
    input.dryRun,
    input.releaseProfile === 'npm',
  );
  for (const { action, relativePath } of [...results, ...changesets]) {
    context.writeStdout(`${relativePath} ${action.replace('would-', 'would ')}\n`);
  }
}

/*** Validate an optional GitHub visibility request independently from the package release profile. */
function parseGitHubVisibility(value: string | undefined): 'private' | 'public' | undefined {
  if (value === undefined) return undefined;
  if (value === 'private' || value === 'public') return value;
  throw new Error('Expected --github-visibility to be public or private.');
}

/*** Read released Devtools toolchain ranges that a standalone package may declare. */
async function readBootstrapToolchainAsync(): Promise<Record<string, unknown>> {
  const ownManifest = await readPackageManifestAsync(resolve(import.meta.dirname, '../../..'));
  return {
    ...(isRecord(ownManifest?.dependencies) ? ownManifest.dependencies : {}),
    ...(isRecord(ownManifest?.devDependencies) ? ownManifest.devDependencies : {}),
    '@ankhorage/devtools': `^${readCurrentDevtoolsVersion()}`,
  };
}
