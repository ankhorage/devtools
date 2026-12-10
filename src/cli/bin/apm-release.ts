#!/usr/bin/env node

import { runApmReleaseCommandAsync } from '../commands/apm/runApmReleaseCommandAsync.js';
import { createCliProcessContext } from '../createCliProcessContext.js';

const [operation, ...argv] = process.argv.slice(2);
if (operation !== 'sync' && operation !== 'validate') {
  console.error(
    'Usage: ankhorage-apm-release <sync|validate> [directory] [--allow-owner-code] [--artifact path] [--expected-integrity value]',
  );
  process.exitCode = 1;
} else {
  const result = await runApmReleaseCommandAsync(operation, argv, createCliProcessContext());
  process.exitCode = result.exitCode;
}
