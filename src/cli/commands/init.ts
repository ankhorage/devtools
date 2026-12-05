import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { isRecord } from '@ankhorage/utility/object';

import {
  resolveManagedTargetDirectory,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';
import { bootstrapFiles } from '../../features/repository-bootstrap/bootstrapFiles.js';
import { initializeBootstrapChangesetsAsync } from '../../features/repository-bootstrap/initializeBootstrapChangesetsAsync.js';
import {
  materializeApplicationStarterAsync,
  planApplicationInfrastructure,
} from '../../features/repository-bootstrap/materializeApplicationStarterAsync.js';
import { planBootstrapManifest } from '../../features/repository-bootstrap/planBootstrapManifest.js';
import { publishBootstrapRepositoryAsync } from '../../features/repository-bootstrap/publishBootstrapRepositoryAsync.js';
import { renderBootstrapLicense } from '../../features/repository-bootstrap/renderBootstrapLicense.js';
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
import { collectBootstrapInputsAsync } from './init/collectBootstrapInputsAsync.js';

interface BootstrapArguments {
  readonly application: ApplicationBootstrapInput | undefined;
  readonly baseBranch: string;
  readonly dryRun: boolean;
  readonly licenseText: string | undefined;
  readonly manifest: Record<string, unknown>;
  readonly metadata: readonly string[];
  readonly releaseProfile: BootstrapReleaseProfile | undefined;
  readonly reconcileGitHub: boolean;
  readonly publishInitialGit: boolean;
  readonly repository: string | undefined;
  readonly target: string;
  readonly visibility: 'private' | 'public' | undefined;
}
interface ApplicationBootstrapInput {
  readonly name: string;
  readonly projectSlug: string;
  readonly uiFramework: 'none' | 'zora';
  readonly version: string;
}
interface InitDependencies {
  readonly publishBootstrapRepositoryAsync?: typeof publishBootstrapRepositoryAsync;
  readonly runBootstrapScriptsAsync?: typeof runBootstrapScriptsAsync;
  readonly runRepositoryCommand?: typeof runRepositoryCommand;
  readonly runRepositoryMetadataCommandAsync?: typeof runRepositoryMetadataCommandAsync;
}
const bootstrapOptions = {
  'base-branch': { type: 'string' },
  'application-target': { type: 'string' },
  'copyright-owner': { type: 'string' },
  'dry-run': { type: 'boolean' },
  'license-file': { type: 'string' },
  'github-visibility': { type: 'string' },
  'infrastructure-config': { type: 'string' },
  description: { type: 'string' },
  homepage: { type: 'string' },
  kind: { type: 'string' },
  keywords: { type: 'string' },
  license: { type: 'string' },
  name: { type: 'string' },
  purpose: { type: 'string' },
  'reconcile-github': { type: 'boolean' },
  'publish-initial-git': { type: 'boolean' },
  'project-type': { type: 'string' },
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
    const operations = resolveInitOperations(dependencies);
    const input = await parseBootstrapArgumentsAsync(argv, context.cwd);
    let existing = await readPackageManifestAsync(input.target);
    let ownerGeneratedFiles: readonly string[] = [];
    if (existing === undefined && input.application !== undefined && !input.dryRun) {
      ownerGeneratedFiles = await materializeApplicationStarterAsync({
        ...input.application,
        targetDirectory: input.target,
      });
      for (const file of ownerGeneratedFiles) context.writeStdout(`${file} created by Projects\n`);
      existing = await readPackageManifestAsync(input.target);
    }
    const planned = planBootstrapManifest(
      applicationManifest(existing, input),
      await readBootstrapToolchainAsync(),
      input.application === undefined ? input.manifest : {},
    );
    await initializeFilesAsync(input.target, input, context);
    if (!input.dryRun && JSON.stringify(existing) !== JSON.stringify(planned)) {
      await mkdir(input.target, { recursive: true });
      await writeFile(join(input.target, 'package.json'), `${JSON.stringify(planned, null, 2)}\n`);
    }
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
    if (!input.dryRun) await operations.runBootstrapScriptsAsync(input.target);
    await operations.publishBootstrapRepositoryAsync({
      baseBranch: input.baseBranch,
      dryRun: input.dryRun,
      manifest: planned,
      ownerGeneratedFiles,
      publishInitialGit: input.publishInitialGit,
      reconcileGitHub: input.reconcileGitHub,
      repository: input.repository,
      target: input.target,
      visibility: input.visibility,
    });
    return { exitCode: 0 };
  } catch (error) {
    context.writeStderr(`${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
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
/*** Parse explicit non-interactive identity inputs before creating project files. */
async function parseBootstrapArgumentsAsync(
  argv: readonly string[],
  cwd: string,
): Promise<BootstrapArguments> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: bootstrapOptions,
  });
  if (positionals.length > 1) throw new Error('Only one target path may be provided.');
  const target = await resolveManagedTargetDirectory(cwd, positionals[0]);
  const existing = await readPackageManifestAsync(target);
  const collected =
    existing === undefined ? await collectBootstrapInputsAsync(values, target) : values;
  const application = resolveApplicationBootstrap(collected, existing === undefined);
  if (existing === undefined) {
    requiredString(collected.title, '--title');
    requiredString(collected.kind, '--kind');
    requiredString(collected.summary, '--summary');
    requiredString(collected.purpose, '--purpose');
  }
  return {
    baseBranch: stringValue(collected['base-branch']) ?? 'main',
    dryRun: collected['dry-run'] === true,
    licenseText: await readLicenseInputsAsync(
      target,
      stringValue(collected.license),
      stringValue(collected['license-file']),
      stringValue(collected['copyright-owner']),
    ),
    application,
    manifest:
      existing === undefined
        ? createInitialManifest(collected, application === undefined ? 'package' : 'application')
        : {},
    metadata: metadataArguments(collected),
    releaseProfile: resolveOptionalReleaseProfile(
      stringValue(collected['release-profile']),
      existing === undefined,
    ),
    reconcileGitHub: collected['reconcile-github'] === true,
    publishInitialGit: collected['publish-initial-git'] === true,
    repository: stringValue(collected.repository),
    target,
    visibility: parseGitHubVisibility(stringValue(collected['github-visibility'])),
  };
}

/*** Keep owner-generated application manifest fields while applying explicit bootstrap identity. */
function applicationManifest(
  existing: Record<string, unknown> | undefined,
  input: BootstrapArguments,
): Record<string, unknown> {
  if (input.application === undefined || existing === undefined) return existing ?? {};
  return {
    ...existing,
    ...input.manifest,
    dependencies: existing.dependencies,
    devDependencies: existing.devDependencies,
    scripts: existing.scripts,
  };
}

/*** Resolve the released Universal Expo routes through their owner materializers. */
function resolveApplicationBootstrap(
  values: Record<string, string | boolean | undefined>,
  fresh: boolean,
): ApplicationBootstrapInput | undefined {
  const projectType = stringValue(values['project-type']) ?? (fresh ? 'application' : 'package');
  if (projectType === 'package') return undefined;
  if (projectType !== 'application')
    throw new Error('Expected --project-type to be application or package.');
  const target = stringValue(values['application-target']) ?? 'universal-expo';
  if (target !== 'universal-expo')
    throw new Error('Application bootstrap supports --application-target universal-expo only.');
  const framework = stringValue(values['ui-framework']) ?? 'zora';
  if (framework !== 'none' && framework !== 'zora')
    throw new Error('Application bootstrap supports --ui-framework zora or none.');
  planApplicationInfrastructure(stringValue(values['infrastructure-config']));
  const name = requiredString(values.name, '--name');
  const repository = requiredString(values.repository, '--repository');
  return {
    name,
    projectSlug: repository.slice(repository.indexOf('/') + 1),
    uiFramework: framework,
    version: stringValue(values.version) ?? '0.1.0',
  };
}
/*** Retain only string-valued command inputs at text-only boundaries. */
function stringValue(value: string | boolean | undefined): string | undefined {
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
  values: Record<string, string | boolean | undefined>,
): readonly string[] {
  return [values.kind, values.title, values.summary, values.purpose].flatMap((value, index) =>
    typeof value === 'string'
      ? [['--kind', '--title', '--summary', '--purpose'][index], value]
      : [],
  );
}

/*** Construct required initial package identity only from confirmed CLI inputs. */
function createInitialManifest(
  values: Record<string, string | boolean | undefined>,
  projectType: 'application' | 'package',
): Record<string, unknown> {
  const repository = requiredString(values.repository, '--repository');
  const releaseProfile = resolveBootstrapReleaseProfile(stringValue(values['release-profile']));
  const publishesToNpm = releaseProfile === 'npm' && projectType === 'package';
  return {
    bugs: { url: `https://github.com/${repository}/issues` },
    description: requiredString(values.description, '--description'),
    ...(projectType === 'package'
      ? {
          exports: { '.': { default: './dist/index.js', types: './dist/index.d.ts' } },
          files: ['dist'],
        }
      : {}),
    homepage: values.homepage ?? `https://github.com/${repository}#readme`,
    keywords: requiredString(values.keywords, '--keywords')
      .split(',')
      .map((keyword) => keyword.trim())
      .filter((keyword) => keyword !== ''),
    license: requiredString(values.license, '--license'),
    name: requiredString(values.name, '--name'),
    private: !publishesToNpm,
    ...(publishesToNpm ? { publishConfig: { access: 'public' } } : {}),
    repository: { type: 'git', url: `git+https://github.com/${repository}.git` },
    version: values.version ?? '0.1.0',
  };
}

/*** Require a non-empty explicit CLI value for fresh project identity. */
function requiredString(value: string | boolean | undefined, option: string): string {
  if (typeof value !== 'string' || value.trim() === '')
    throw new Error(`Supply ${option} for a new package.`);
  return value;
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
          { relativePath: 'LICENSE', mode: 'create-only' as const, contents: input.licenseText },
        ];
  const results = await syncManagedFiles(target, files, { dryRun: input.dryRun });
  const changesets = await initializeBootstrapChangesetsAsync(
    target,
    input.baseBranch,
    input.dryRun,
    input.releaseProfile === 'npm',
  );
  for (const { relativePath, action } of [...results, ...changesets]) {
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

/*** Read an explicit license file only when a project does not already own LICENSE. */
async function readLicenseInputsAsync(
  target: string,
  license: string | undefined,
  licenseFile: string | undefined,
  copyrightOwner: string | undefined,
): Promise<string | undefined> {
  if (await Bun.file(join(target, 'LICENSE')).exists()) return undefined;
  if (copyrightOwner?.trim() === undefined || copyrightOwner.trim() === '')
    throw new Error('Supply --copyright-owner to create LICENSE.');
  if (licenseFile !== undefined)
    return await readExplicitLicenseAsync(target, licenseFile, copyrightOwner);
  const template = renderBootstrapLicense(license, copyrightOwner);
  if (template === undefined)
    throw new Error('Supply --license-file for a license without a built-in SPDX template.');
  return template;
}

/*** Read an explicitly supplied license file while preserving its declared copyright owner. */
async function readExplicitLicenseAsync(
  target: string,
  licenseFile: string,
  copyrightOwner: string,
): Promise<string> {
  const contents = await readFile(resolve(target, licenseFile), 'utf8');
  if (!contents.includes(copyrightOwner))
    throw new Error('The license text must include the explicit copyright owner.');
  return contents;
}
