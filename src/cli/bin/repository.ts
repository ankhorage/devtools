#!/usr/bin/env node

import { findDevtoolsCommandByPath } from '../commands.js';
import { createCliProcessContext } from '../createCliProcessContext.js';
import { runRepositoryCommand } from '../runRepositoryCommand.js';

const [firstArgument, secondArgument, ...remainingArguments] = process.argv.slice(2);
const scopedCommand =
  secondArgument === 'status' || secondArgument === 'sync'
    ? findDevtoolsCommandByPath([firstArgument, secondArgument])
    : undefined;
const command = scopedCommand ?? findDevtoolsCommandByPath([firstArgument]);
const argv =
  scopedCommand === undefined ? [secondArgument, ...remainingArguments] : remainingArguments;

if (command?.kind !== 'repository') {
  console.error('Usage: ankhorage-repository [scope] <sync|status> [directory] [--dry-run]');
  process.exitCode = 1;
} else {
  const result = await runRepositoryCommand(command, argv, createCliProcessContext());
  process.exitCode = result.exitCode;
}
