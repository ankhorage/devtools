import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type { RepositoryMetadata } from '@ankhorage/contracts/metadata';
import { evaluateRepositoryMetadataPreflight } from '@ankhorage/rules-repository';
import { isRecord } from '@ankhorage/utility/object';

import type { DevtoolsRepositoryCommandContext } from '../../../types/provider-command.js';

import { readRepositoryMetadataFactAsync } from './readRepositoryMetadataFactAsync.js';

/*** Initialize or inspect authored repository metadata without turning it into an enforcement gate. */
export async function runRepositoryMetadataCommandAsync(
  operation: 'init' | 'status',
  argv: readonly string[],
  context: DevtoolsRepositoryCommandContext,
): Promise<{ readonly exitCode: number }> {
  try {
    const input = parseMetadataArguments(argv, operation === 'init');
    const targetDirectory = resolve(context.cwd, input.targetPath ?? '.');
    await assertDirectoryAsync(targetDirectory);
    const fact = await readRepositoryMetadataFactAsync(targetDirectory);
    let plannedDocument: RepositoryMetadata | undefined;

    if (operation === 'init' && !fact.exists) {
      const result = await initializeMetadataAsync(targetDirectory, fact.path, input);
      plannedDocument = result.document;
      context.writeStdout(`${result.marker} ${fact.path}\n`);
    }

    const status =
      input.dryRun && !fact.exists && operation === 'init'
        ? { ...fact, document: plannedDocument, exists: true }
        : await readRepositoryMetadataFactAsync(targetDirectory);
    const evaluation = evaluateRepositoryMetadataPreflight({
      cliCommands: [],
      imports: [],
      metadata: { ...status, eligibility: 'applicable', managed: true },
      packageJson: { dependencies: [], exports: [], fields: {}, scripts: {} },
      paths: [],
      workflowBunVersions: {},
    });
    const tasks = authoredTasks(status.document);
    writeMetadataStatus(evaluation.findings, tasks, status.path, context);
    return { exitCode: evaluation.findings.length === 0 && tasks.length === 0 ? 0 : 1 };
  } catch (error) {
    context.writeStderr(`${getErrorMessage(error)}\n`);
    return { exitCode: 1 };
  }
}

interface MetadataArguments {
  readonly dryRun: boolean;
  readonly kind: string | undefined;
  readonly purpose: string | undefined;
  readonly summary: string | undefined;
  readonly targetPath: string | undefined;
  readonly title: string | undefined;
}

/*** Parse deterministic metadata command arguments without consulting network or ambient configuration. */
function parseMetadataArguments(argv: readonly string[], allowDryRun: boolean): MetadataArguments {
  let dryRun = false;
  let kind: string | undefined;
  let purpose: string | undefined;
  let summary: string | undefined;
  let targetPath: string | undefined;
  let title: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv.at(index);
    if (argument === undefined) throw new Error('Missing metadata argument.');
    if (argument === '--dry-run') {
      if (!allowDryRun) throw new Error('--dry-run is only valid for metadata init.');
      dryRun = true;
    } else if (isMetadataValueOption(argument)) {
      const value = argv.at(index + 1);
      if (!allowDryRun || value === undefined || value.startsWith('-')) {
        throw new Error(`Supply a value for ${argument}.`);
      }
      ({ kind, purpose, summary, title } = assignMetadataValue(argument, value, {
        kind,
        purpose,
        summary,
        title,
      }));
      index += 1;
    } else if (argument.startsWith('-')) {
      throw new Error(`Unknown option: ${argument}`);
    } else if (targetPath === undefined) {
      targetPath = argument;
    } else {
      throw new Error('Only one target path may be provided.');
    }
  }
  return { dryRun, kind, purpose, summary, targetPath, title };
}

/*** Identify metadata initialization options that require a following authored value. */
function isMetadataValueOption(
  value: string,
): value is '--kind' | '--purpose' | '--summary' | '--title' {
  return ['--kind', '--purpose', '--summary', '--title'].includes(value);
}

/*** Apply one explicit metadata input without accepting arbitrary option names. */
function assignMetadataValue(
  option: '--kind' | '--purpose' | '--summary' | '--title',
  value: string,
  input: Pick<MetadataArguments, 'kind' | 'purpose' | 'summary' | 'title'>,
): Pick<MetadataArguments, 'kind' | 'purpose' | 'summary' | 'title'> {
  if (option === '--kind') return { ...input, kind: value };
  if (option === '--purpose') return { ...input, purpose: value };
  if (option === '--summary') return { ...input, summary: value };
  return { ...input, title: value };
}

/*** Require a local directory before any metadata inspection or initialization. */
async function assertDirectoryAsync(targetDirectory: string): Promise<void> {
  await access(targetDirectory);
}

/*** Create an intentionally incomplete authored template only when metadata is absent. */
async function initializeMetadataAsync(
  targetDirectory: string,
  relativePath: string,
  input: MetadataArguments,
): Promise<{ readonly document: RepositoryMetadata | undefined; readonly marker: string }> {
  const destination = join(targetDirectory, relativePath);
  const template = await metadataTemplateAsync(targetDirectory, input);
  if (input.dryRun) return { document: template.document, marker: '+' };
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, `${JSON.stringify(template.contents, null, 2)}\n`);
  return { document: template.document, marker: '+' };
}

/*** Build a template from only independently verifiable local repository facts. */
async function metadataTemplateAsync(
  targetDirectory: string,
  input: MetadataArguments,
): Promise<{
  readonly contents: Record<string, unknown>;
  readonly document: RepositoryMetadata | undefined;
}> {
  const manifest = await readManifestAsync(targetDirectory);
  const kind = input.kind ?? 'tooling';
  const contents = {
    kind,
    purpose: input.purpose ?? '',
    schemaVersion: 1 as const,
    summary: input.summary ?? '',
    title: input.title ?? (typeof manifest.name === 'string' ? manifest.name : ''),
  };
  return {
    contents,
    document: isRepositoryMetadataKind(kind) ? { ...contents, kind } : undefined,
  };
}

/*** Recognize the complete authored repository profile vocabulary before simulating a dry run. */
function isRepositoryMetadataKind(value: string): value is RepositoryMetadata['kind'] {
  return [
    'adapter',
    'application',
    'configuration',
    'contract',
    'infrastructure',
    'library',
    'tooling',
    'website',
  ].includes(value);
}

/*** Read package metadata defensively; absence never fabricates author-owned content. */
async function readManifestAsync(targetDirectory: string): Promise<Record<string, unknown>> {
  const manifestPath = join(targetDirectory, 'package.json');
  if (!(await pathExistsAsync(manifestPath))) return {};
  const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
  return isRecord(parsed) ? parsed : {};
}

/*** Identify human-authored fields that deliberately remain absent from the bootstrap template. */
function authoredTasks(document: RepositoryMetadata | undefined): readonly string[] {
  if (document === undefined) return ['create structurally valid repository metadata'];
  return [
    ...(document.summary.trim() === '' ? ['author summary'] : []),
    ...(document.purpose.trim() === '' ? ['author purpose'] : []),
  ];
}

/*** Render preflight findings and ownership tasks as deterministic actionable CLI output. */
function writeMetadataStatus(
  findings: readonly {
    readonly message: string;
    readonly subjects: readonly { readonly path?: string }[];
  }[],
  tasks: readonly string[],
  path: string,
  context: DevtoolsRepositoryCommandContext,
): void {
  for (const finding of findings)
    context.writeStdout(`! ${finding.subjects[0]?.path ?? path} ${finding.message}\n`);
  for (const task of tasks) context.writeStdout(`? ${path} ${task}\n`);
  if (findings.length === 0 && tasks.length === 0) context.writeStdout(`✓ ${path} current\n`);
}

/*** Test one local path without shelling out or consulting external state. */
async function pathExistsAsync(path: string): Promise<boolean> {
  return await access(path).then(
    () => true,
    () => false,
  );
}

/*** Normalize any boundary error for the CLI adapter. */
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
