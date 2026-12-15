#!/usr/bin/env node

import { runFallowCheckAsync } from '../commands/fallow/runFallowCheckAsync.js';
import { createCliProcessContext } from '../createCliProcessContext.js';

const [operation, ...argv] = process.argv.slice(2);

if (operation !== 'check') {
  console.error('Usage: ankhorage-fallow check');
  process.exitCode = 1;
} else {
  const result = await runFallowCheckAsync(argv, {
    ...createCliProcessContext(),
    env: process.env,
  });
  process.exitCode = result.exitCode;
}
