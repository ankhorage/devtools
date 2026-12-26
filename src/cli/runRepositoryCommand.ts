import { join } from 'node:path';

import { resolveBuildTargetManagedFilesAsync } from '../features/build-targets/application/resolveBuildTargetManagedFilesAsync.js';
import {
  inspectManagedFiles,
  type ManagedFileDefinition,
  type ManagedFileStatus,
  type ManagedFileSyncResult,
  resolveManagedTargetDirectory,
  syncManagedFiles,
} from '../features/managed-files/managedFiles.js';
import { bootstrapFiles } from '../features/repository-bootstrap/bootstrapFiles.js';
import { agentsManagedFiles } from '../tools/agents/index.js';
import { eslintManagedFiles } from '../tools/eslint/managed.js';
import { gitignoreManagedFiles } from '../tools/gitignore/index.js';
import { getKnipManagedFiles } from '../tools/knip/managed.js';
import {
  inspectChangesetsConfigAsync,
  inspectPackageManifest,
  readCurrentDevtoolsVersion,
  syncPackageManifest,
} from '../tools/package/index.js';
import { inspectMissingPackageScriptsAsync } from '../tools/package/inspectMissingPackageScriptsAsync.js';
import {
  planBunDependencySync,
  syncBunDependencies,
} from '../tools/package/syncBunDependencies.js';
import { prettierManagedFiles } from '../tools/prettier/managed.js';
import { inspectManagedSkills, syncManagedSkills } from '../tools/skills/managed.js';
import { vscodeManagedFiles } from '../tools/vscode/index.js';
import { releaseWorkflowForBootstrap, workflowManagedFiles } from '../tools/workflows/index.js';
import { synchronizeReleaseTokenPermissionsAsync } from '../tools/workflows/synchronizeReleaseTokenPermissionsAsync.js';
import type { DevtoolsRepositoryCommandContext } from '../types/provider-command.js';

import type { DevtoolsRepositoryCommandDefinition } from './commands.js';

export interface DevtoolsRepositoryCommandResult {
  readonly exitCode: number;
}

interface ParsedRepositoryArguments {
  readonly dryRun: boolean;
  readonly releaseTokenPermissionsOnly: boolean;
  readonly skipDependencies: boolean;
  readonly targetPath: string | undefined;
}

export async function runRepositoryCommand(
  command: DevtoolsRepositoryCommandDefinition,
  argv: readonly string[],
  context: DevtoolsRepositoryCommandContext,
): Promise<DevtoolsRepositoryCommandResult> {
  try {
    const parsed = parseRepositoryArguments(argv, command.operation === 'sync', command.scope);
    const targetDirectory = await resolveManagedTargetDirectory(context.cwd, parsed.targetPath);
    const devtoolsVersion = readCurrentDevtoolsVersion();

    if (parsed.releaseTokenPermissionsOnly) {
      return await runReleaseTokenPermissionsOnly(command, targetDirectory, parsed, context);
    }
    return command.operation === 'status'
      ? await runStatus(command.scope, targetDirectory, devtoolsVersion, context)
      : await runSync(command.scope, targetDirectory, devtoolsVersion, parsed, context);
  } catch (error) {
    context.writeStderr(`${getErrorMessage(error)}\n`);
    return { exitCode: 1 };
  }
}

export function parseRepositoryArguments(
  argv: readonly string[],
  allowDryRun: boolean,
  scope?: DevtoolsRepositoryCommandDefinition['scope'],
): ParsedRepositoryArguments {
  let dryRun = false;
  let releaseTokenPermissionsOnly = false;
  let skipDependencies = false;
  let targetPath: string | undefined;

  for (const argument of argv) {
    if (argument === '--dry-run') {
      if (!allowDryRun) {
        throw new Error('--dry-run is only valid for sync commands.');
      }
      dryRun = true;
      continue;
    }
    if (argument === '--skip-dependencies') {
      if (!allowDryRun || scope !== 'package') {
        throw new Error('--skip-dependencies is only valid for package sync.');
      }
      skipDependencies = true;
      continue;
    }
    if (argument === '--release-token-permissions-only') {
      if (scope !== 'workflows') {
        throw new Error('--release-token-permissions-only is only valid for workflows commands.');
      }
      releaseTokenPermissionsOnly = true;
      continue;
    }

    if (argument.startsWith('-')) {
      throw new Error(`Unknown option: ${argument}`);
    }
    if (targetPath !== undefined) {
      throw new Error('Only one target path may be provided.');
    }
    targetPath = argument;
  }

  return { dryRun, releaseTokenPermissionsOnly, skipDependencies, targetPath };
}

/*** Run the opt-in release-token permission repair without synchronizing unrelated workflow files. */
async function runReleaseTokenPermissionsOnly(
  command: DevtoolsRepositoryCommandDefinition,
  targetDirectory: string,
  parsed: ParsedRepositoryArguments,
  context: DevtoolsRepositoryCommandContext,
): Promise<DevtoolsRepositoryCommandResult> {
  const result = await synchronizeReleaseTokenPermissionsAsync({
    dryRun: parsed.dryRun,
    operation: command.operation,
    targetDirectory,
  });
  if ('state' in result) {
    writeStatusOutput([result], context);
    return { exitCode: result.state === 'current' ? 0 : 1 };
  }
  writeSyncOutput([result], context);
  return { exitCode: 0 };
}

async function runStatus(
  scope: DevtoolsRepositoryCommandDefinition['scope'],
  targetDirectory: string,
  devtoolsVersion: string,
  context: DevtoolsRepositoryCommandContext,
): Promise<DevtoolsRepositoryCommandResult> {
  const statuses: ManagedFileStatus[] = [];
  if (scope === 'all' || scope === 'package') {
    statuses.push(await inspectPackageManifest(targetDirectory, devtoolsVersion));
    const changesets = await inspectChangesetsConfigAsync(targetDirectory);
    if (changesets !== undefined) statuses.push(changesets);
    statuses.push(...(await inspectMissingPackageScriptsAsync(targetDirectory)));
  }
  statuses.push(
    ...(await inspectManagedFiles(
      targetDirectory,
      await getManagedFilesAsync(scope, targetDirectory),
    )),
  );
  if (scope === 'all' || scope === 'skills') {
    statuses.push(...(await inspectManagedSkills(targetDirectory, devtoolsVersion)));
  }

  writeStatusOutput(statuses, context);
  return { exitCode: statuses.some((status) => status.state !== 'current') ? 1 : 0 };
}

async function runSync(
  scope: DevtoolsRepositoryCommandDefinition['scope'],
  targetDirectory: string,
  devtoolsVersion: string,
  { dryRun, skipDependencies }: ParsedRepositoryArguments,
  context: DevtoolsRepositoryCommandContext,
): Promise<DevtoolsRepositoryCommandResult> {
  const results: ManagedFileSyncResult[] = [];
  if (scope === 'all' || scope === 'package') {
    results.push(await syncPackageManifest(targetDirectory, devtoolsVersion, { dryRun }));
  }
  results.push(
    ...(await syncManagedFiles(
      targetDirectory,
      await getManagedFilesAsync(scope, targetDirectory, context.bootstrap === true),
      { dryRun, preserveExisting: context.bootstrap === true },
    )),
  );
  if (scope === 'all' || scope === 'skills') {
    results.push(...(await syncManagedSkills(targetDirectory, devtoolsVersion, { dryRun })));
  }
  const shouldSyncDependencies = scope === 'all' || scope === 'package';
  if (shouldSyncDependencies && !skipDependencies) {
    results.push(await resolveDependencySyncAsync(targetDirectory, dryRun, context));
  }

  writeSyncOutput(results, context);
  if (shouldSyncDependencies && !(dryRun && context.bootstrap === true)) {
    const changesets = await inspectChangesetsConfigAsync(targetDirectory);
    if (changesets?.state === 'missing' && context.bootstrap !== true) {
      writeStatusOutput([changesets], context);
    }
    writeStatusOutput(await inspectMissingPackageScriptsAsync(targetDirectory), context);
  }
  return { exitCode: 0 };
}

/*** Plan or apply the dependency resolution refresh of a package synchronization. */
async function resolveDependencySyncAsync(
  targetDirectory: string,
  dryRun: boolean,
  context: DevtoolsRepositoryCommandContext,
): Promise<ManagedFileSyncResult> {
  if (dryRun) return planBunDependencySync(targetDirectory);
  const syncDependencies = context.syncDependencies ?? syncBunDependencies;
  return await syncDependencies(targetDirectory);
}

async function getManagedFilesAsync(
  scope: DevtoolsRepositoryCommandDefinition['scope'],
  targetDirectory: string,
  bootstrap = false,
): Promise<readonly ManagedFileDefinition[]> {
  const definitionsByScope = {
    agents: agentsManagedFiles,
    eslint: eslintManagedFiles,
    knip: getKnipManagedFiles(bootstrap),
    prettier: prettierManagedFiles,
    skills: [],
    vscode: vscodeManagedFiles,
    workflows: bootstrap ? releaseWorkflowForBootstrap : workflowManagedFiles,
  } as const;

  if (scope === 'all') {
    const shouldInitializeTypeScriptConfigs =
      (await Bun.file(join(targetDirectory, 'src/index.ts')).exists()) &&
      !(await Bun.file(join(targetDirectory, 'tsconfig.json')).exists());
    return [
      ...Object.values(definitionsByScope).flat(),
      ...gitignoreManagedFiles,
      ...((await Bun.file(join(targetDirectory, 'src/index.ts')).exists())
        ? bootstrapFiles.filter(
            (file) =>
              file.relativePath === 'paradox.config.json' ||
              (shouldInitializeTypeScriptConfigs && file.relativePath.startsWith('tsconfig')),
          )
        : []),
      ...(await resolveBuildTargetManagedFilesAsync(targetDirectory)),
    ];
  }
  if (scope === 'package') {
    return [];
  }
  return (
    new Map<string, readonly ManagedFileDefinition[]>(Object.entries(definitionsByScope)).get(
      scope,
    ) ?? []
  );
}

function writeStatusOutput(
  statuses: readonly ManagedFileStatus[],
  context: DevtoolsRepositoryCommandContext,
): void {
  for (const status of statuses) {
    if (status.state === 'current') {
      context.writeStdout(`✓ ${status.relativePath}\n`);
    } else if (isRepositoryOwnedScriptStatus(status.relativePath)) {
      context.writeStdout(
        `${formatMissingRepositoryOwnedScript(status.relativePath, status.state)}\n`,
      );
    } else {
      context.writeStdout(`${formatManagedDrift(status.relativePath, status.state)}\n`);
    }
  }
}

/*** Identify package-script diagnostics that status reports but cannot synchronize. */
function isRepositoryOwnedScriptStatus(relativePath: string): boolean {
  return relativePath.startsWith('package.json#scripts.');
}

/*** Explain how to reconcile one managed artifact without treating repository-owned files as managed. */
function formatManagedDrift(
  relativePath: string,
  state: Exclude<ManagedFileStatus['state'], 'current'>,
): string {
  return `✗ ${relativePath} ${state} (managed by @ankhorage/devtools; synchronize with ankh devtools sync .)`;
}

/*** Explain how to add a required script without misrepresenting it as generated content. */
function formatMissingRepositoryOwnedScript(
  relativePath: string,
  state: Exclude<ManagedFileStatus['state'], 'current'>,
): string {
  return `✗ ${relativePath} ${state} (repository-owned required script; add it to package.json)`;
}

function writeSyncOutput(
  results: readonly ManagedFileSyncResult[],
  context: DevtoolsRepositoryCommandContext,
): void {
  for (const result of results) {
    const prefix = getActionPrefix(result.action);
    context.writeStdout(`${prefix} ${result.relativePath} ${formatAction(result.action)}\n`);
  }
}

function getActionPrefix(action: ManagedFileSyncResult['action']): string {
  if (action === 'unchanged') {
    return '✓';
  }
  if (action === 'created' || action === 'would-create') {
    return '+';
  }
  if (action === 'removed' || action === 'would-remove') {
    return '-';
  }
  return '↻';
}

function formatAction(action: ManagedFileSyncResult['action']): string {
  switch (action) {
    case 'created':
      return 'created';
    case 'updated':
      return 'updated';
    case 'removed':
      return 'removed';
    case 'unchanged':
      return 'unchanged';
    case 'would-create':
      return 'would create';
    case 'would-remove':
      return 'would remove';
    case 'would-update':
      return 'would update';
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
