import type { Capability } from '@ankhorage/contracts/capability';

import { externalToolCommands } from './commands/externalToolCommands.js';

export type DevtoolsToolName = 'changeset' | 'format' | 'knip' | 'lint';
type DevtoolsManagedScope =
  'agents' | 'all' | 'eslint' | 'knip' | 'package' | 'prettier' | 'skills' | 'vscode' | 'workflows';
type DevtoolsManagedOperation = 'status' | 'sync';

interface DevtoolsCommandBase {
  readonly capability: Capability['id'];
  readonly path: readonly [string, ...string[]];
  readonly summary: string;
}
export interface DevtoolsExternalCommandDefinition extends DevtoolsCommandBase {
  readonly binName: 'changeset' | 'eslint' | 'knip' | 'prettier';
  readonly defaultArgs: readonly string[];
  readonly kind: 'external';
  readonly packageName: '@changesets/cli' | 'eslint' | 'knip' | 'prettier';
  readonly toolName: DevtoolsToolName;
}
export interface DevtoolsRepositoryCommandDefinition extends DevtoolsCommandBase {
  readonly kind: 'repository';
  readonly operation: DevtoolsManagedOperation;
  readonly scope: DevtoolsManagedScope;
}

interface DevtoolsApmReleaseCommandDefinition extends DevtoolsCommandBase {
  readonly kind: 'apm-release';
  readonly operation: 'sync' | 'validate';
}

interface DevtoolsStructureCommandDefinition extends DevtoolsCommandBase {
  readonly kind: 'structure';
  readonly operation: 'build' | 'check';
}

interface DevtoolsMetadataCommandDefinition extends DevtoolsCommandBase {
  readonly kind: 'metadata';
  readonly operation: 'init' | 'status';
}

export type DevtoolsCommandDefinition =
  | DevtoolsApmReleaseCommandDefinition
  | (DevtoolsCommandBase & { readonly kind: 'init' })
  | DevtoolsExternalCommandDefinition
  | DevtoolsMetadataCommandDefinition
  | DevtoolsRepositoryCommandDefinition
  | DevtoolsStructureCommandDefinition;

const DEVTOOLS_COMMANDS = [
  {
    capability: 'devtools.apm.sync',
    kind: 'apm-release',
    operation: 'sync',
    path: ['apm', 'sync'],
    summary: 'Bind owner metadata to the Changesets release version.',
  },
  {
    capability: 'devtools.apm.validate',
    kind: 'apm-release',
    operation: 'validate',
    path: ['apm', 'validate'],
    summary: 'Validate the exact packed APM release artifact.',
  },
  {
    capability: 'devtools.structure.build',
    kind: 'structure',
    operation: 'build',
    path: ['structure', 'build'],
    summary: 'Generate deterministic structural descriptor evidence.',
  },
  {
    capability: 'devtools.structure.check',
    kind: 'structure',
    operation: 'check',
    path: ['structure', 'check'],
    summary: 'Verify structural descriptor evidence is current.',
  },
  {
    capability: 'devtools.metadata.init',
    kind: 'metadata',
    operation: 'init',
    path: ['metadata', 'init'],
    summary: 'Create only missing repository metadata templates.',
  },
  {
    capability: 'devtools.metadata.status',
    kind: 'metadata',
    operation: 'status',
    path: ['metadata', 'status'],
    summary: 'Report advisory authored repository metadata status.',
  },
  externalToolCommands(
    ['changeset', 'create'],
    'changeset',
    'devtools.changeset',
    'Create a Changeset.',
    [],
  ),
  externalToolCommands(
    ['changeset', 'status'],
    'changeset',
    'devtools.changeset',
    'Check Changeset release status.',
    ['status', '--since=origin/main'],
  ),
  externalToolCommands(
    ['changeset', 'version'],
    'changeset',
    'devtools.changeset',
    'Apply Changeset release versions.',
    ['version'],
  ),
  externalToolCommands(
    ['changeset', 'publish'],
    'changeset',
    'devtools.changeset',
    'Publish the Changeset release.',
    ['publish'],
  ),
  externalToolCommands(
    ['lint', 'check'],
    'lint',
    'devtools.lint',
    'Check source files with ESLint.',
    ['.', '--cache', '--cache-strategy', 'content', '--max-warnings=0'],
  ),
  externalToolCommands(
    ['lint', 'apply'],
    'lint',
    'devtools.lint',
    'Apply ESLint fixes to source files.',
    ['.', '--cache', '--cache-strategy', 'content', '--fix', '--max-warnings=0'],
  ),
  externalToolCommands(
    ['format', 'check'],
    'format',
    'devtools.format',
    'Check source formatting with Prettier.',
    ['--check', '.', '--cache', '--cache-strategy', 'content'],
  ),
  externalToolCommands(
    ['format', 'apply'],
    'format',
    'devtools.format',
    'Apply Prettier formatting to source files.',
    ['--write', '.', '--cache', '--cache-strategy', 'content'],
  ),
  externalToolCommands(
    ['knip', 'check'],
    'knip',
    'devtools.knip',
    'Check unused code with Knip.',
    [],
  ),
  {
    capability: 'devtools.init',
    kind: 'init',
    path: ['init'],
    summary: 'Initialize a standalone public TypeScript package.',
  },
  repositoryCommand(
    ['sync'],
    'devtools.sync',
    'Synchronize all managed repository setup.',
    'all',
    'sync',
  ),
  repositoryCommand(
    ['status'],
    'devtools.status',
    'Report drift for all managed repository setup.',
    'all',
    'status',
  ),
  repositoryCommand(
    ['agents', 'sync'],
    'devtools.agents.sync',
    'Synchronize the canonical repository agent instructions.',
    'agents',
    'sync',
  ),
  repositoryCommand(
    ['agents', 'status'],
    'devtools.agents.status',
    'Report drift for the canonical repository agent instructions.',
    'agents',
    'status',
  ),
  repositoryCommand(
    ['skills', 'sync'],
    'devtools.skills.sync',
    'Synchronize canonical repository-local agent skills.',
    'skills',
    'sync',
  ),
  repositoryCommand(
    ['skills', 'status'],
    'devtools.skills.status',
    'Report drift for canonical repository-local agent skills.',
    'skills',
    'status',
  ),
  repositoryCommand(
    ['eslint', 'sync'],
    'devtools.eslint.sync',
    'Synchronize the shared ESLint setup.',
    'eslint',
    'sync',
  ),
  repositoryCommand(
    ['eslint', 'status'],
    'devtools.eslint.status',
    'Report drift for the shared ESLint setup.',
    'eslint',
    'status',
  ),
  repositoryCommand(
    ['prettier', 'sync'],
    'devtools.prettier.sync',
    'Synchronize the shared Prettier setup.',
    'prettier',
    'sync',
  ),
  repositoryCommand(
    ['prettier', 'status'],
    'devtools.prettier.status',
    'Report drift for the shared Prettier setup.',
    'prettier',
    'status',
  ),
  repositoryCommand(
    ['knip', 'sync'],
    'devtools.knip.sync',
    'Synchronize the shared Knip setup.',
    'knip',
    'sync',
  ),
  repositoryCommand(
    ['knip', 'status'],
    'devtools.knip.status',
    'Report drift for the shared Knip setup.',
    'knip',
    'status',
  ),
  repositoryCommand(
    ['package', 'sync'],
    'devtools.package.sync',
    'Synchronize the shared package.json contract.',
    'package',
    'sync',
  ),
  repositoryCommand(
    ['package', 'status'],
    'devtools.package.status',
    'Report drift for the shared package.json contract.',
    'package',
    'status',
  ),
  repositoryCommand(
    ['workflows', 'sync'],
    'devtools.workflows.sync',
    'Synchronize the canonical GitHub Actions workflows.',
    'workflows',
    'sync',
  ),
  repositoryCommand(
    ['workflows', 'status'],
    'devtools.workflows.status',
    'Report drift for the canonical GitHub Actions workflows.',
    'workflows',
    'status',
  ),
  repositoryCommand(
    ['vscode', 'sync'],
    'devtools.vscode.sync',
    'Synchronize the canonical VS Code workspace configuration.',
    'vscode',
    'sync',
  ),
  repositoryCommand(
    ['vscode', 'status'],
    'devtools.vscode.status',
    'Report drift for the canonical VS Code workspace configuration.',
    'vscode',
    'status',
  ),
] as const satisfies readonly DevtoolsCommandDefinition[];
export function getDevtoolsCommands(): readonly DevtoolsCommandDefinition[] {
  return DEVTOOLS_COMMANDS;
}
export { findDevtoolsCommandByPath } from './commands/findDevtoolsCommandByPath.js';
export { findExternalToolCommand as getDevtoolsToolCommand } from './commands/findExternalToolCommand.js';

function repositoryCommand(
  path: DevtoolsRepositoryCommandDefinition['path'],
  capability: Capability['id'],
  summary: string,
  scope: DevtoolsManagedScope,
  operation: DevtoolsManagedOperation,
): DevtoolsRepositoryCommandDefinition {
  return { capability, kind: 'repository', operation, path, scope, summary };
}
