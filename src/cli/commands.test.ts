import { expect, test } from 'bun:test';

import {
  findDevtoolsCommandByPath,
  getDevtoolsCommands,
  getDevtoolsToolCommand,
} from './commands.js';

const repositoryCommandPaths = [
  'apm sync',
  'apm validate',
  'structure build',
  'structure check',
  'metadata init',
  'metadata status',
  'changeset create',
  'changeset status',
  'changeset version',
  'changeset publish',
  'fallow check',
  'lint check',
  'lint apply',
  'format check',
  'format apply',
  'knip check',
  'init',
  'sync',
  'status',
  'agents sync',
  'agents status',
  'skills sync',
  'skills status',
  'eslint sync',
  'eslint status',
  'prettier sync',
  'prettier status',
  'knip sync',
  'knip status',
  'package sync',
  'package status',
  'workflows sync',
  'workflows status',
  'vscode sync',
  'vscode status',
];

test('defines the exact provider-backed command surface', () => {
  expect(getDevtoolsCommands().map((command) => command.path.join(' '))).toEqual(
    repositoryCommandPaths,
  );
});

test('resolves single- and multi-segment command paths', () => {
  expect(getDevtoolsToolCommand('changeset', 'create')).toMatchObject({
    binName: 'changeset',
    capability: 'devtools.changeset',
    packageName: '@changesets/cli',
  });
  expect(getDevtoolsToolCommand('lint', 'check').capability).toBe('devtools.lint');
  expect(findDevtoolsCommandByPath(['changeset', 'status'])).toMatchObject({
    defaultArgs: ['status', '--since=origin/main'],
  });
  expect(findDevtoolsCommandByPath(['lint', 'check'])).toMatchObject({
    defaultArgs: ['.', '--cache', '--cache-strategy', 'content', '--max-warnings=0'],
  });
  expect(findDevtoolsCommandByPath(['format', 'apply'])).toMatchObject({
    defaultArgs: ['--write', '.', '--cache', '--cache-strategy', 'content'],
  });
  expect(findDevtoolsCommandByPath(['init'])?.capability).toBe('devtools.init');
  expect(findDevtoolsCommandByPath(['agents', 'sync'])?.capability).toBe('devtools.agents.sync');
  expect(findDevtoolsCommandByPath(['skills', 'status'])?.capability).toBe(
    'devtools.skills.status',
  );
  expect(findDevtoolsCommandByPath(['structure', 'build'])?.capability).toBe(
    'devtools.structure.build',
  );
  expect(findDevtoolsCommandByPath(['structure', 'check'])?.capability).toBe(
    'devtools.structure.check',
  );
  expect(findDevtoolsCommandByPath(['metadata', 'init'])?.capability).toBe(
    'devtools.metadata.init',
  );
  expect(findDevtoolsCommandByPath(['eslint', 'sync'])?.capability).toBe('devtools.eslint.sync');
  expect(findDevtoolsCommandByPath(['package', 'status'])?.capability).toBe(
    'devtools.package.status',
  );
  expect(findDevtoolsCommandByPath(['workflows', 'sync'])?.capability).toBe(
    'devtools.workflows.sync',
  );
  expect(findDevtoolsCommandByPath(['vscode', 'status'])?.capability).toBe(
    'devtools.vscode.status',
  );
  expect(findDevtoolsCommandByPath(['dev', 'sync'])).toBeNull();
  expect(findDevtoolsCommandByPath(['workflows'])).toBeNull();
});

test('resolves the Fallow duplicate check command', () => {
  expect(getDevtoolsToolCommand('fallow', 'check')).toMatchObject({
    binName: 'fallow',
    capability: 'devtools.fallow',
    packageName: 'fallow',
  });
});
