#!/usr/bin/env node

import { runStructureGenerationCommandAsync } from '../commands/structure/runStructureGenerationCommandAsync.js';
import { createCliProcessContext } from '../createCliProcessContext.js';

const [operation, ...argv] = process.argv.slice(2);
if (operation !== 'build' && operation !== 'check') {
  console.error('Usage: ankhorage-structure <build|check> [directory]');
  process.exitCode = 1;
} else {
  const result = await runStructureGenerationCommandAsync(
    operation,
    argv,
    createCliProcessContext(),
  );
  process.exitCode = result.exitCode;
}
