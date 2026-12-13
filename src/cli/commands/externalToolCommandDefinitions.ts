import type { DevtoolsExternalCommandDefinition } from '../commands.js';

import { externalToolCommands } from './externalToolCommands.js';

const legacyExternalToolCommandDefinitions = [
  externalToolCommands(
    ['changeset'],
    'changeset',
    'devtools.changeset',
    'Run the shared Changesets toolchain.',
    [],
  ),
  externalToolCommands(['lint'], 'lint', 'devtools.lint', 'Run the shared ESLint toolchain.', []),
  externalToolCommands(
    ['format'],
    'format',
    'devtools.format',
    'Run the shared Prettier toolchain.',
    [],
  ),
  externalToolCommands(['knip'], 'knip', 'devtools.knip', 'Run the shared Knip toolchain.', []),
] as const satisfies readonly DevtoolsExternalCommandDefinition[];

/*** Define legacy and operation-based commands during the script-contract transition. */
export const externalToolCommandDefinitions = [
  ...legacyExternalToolCommandDefinitions,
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
] as const satisfies readonly DevtoolsExternalCommandDefinition[];
