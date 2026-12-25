import { expect, test } from 'bun:test';

import type { DevtoolsProviderCommandContext } from '../../../types/provider-command.js';

import { runFallowCheckAsync } from './runFallowCheckAsync.js';

test('runs Fallow duplication with its blocking native gate when duplication is enabled', async () => {
  const calls: string[] = [];
  const context = createContext();

  const result = await runFallowCheckAsync([], context, {
    readConfiguration: () =>
      Promise.resolve({
        exitCode: 0,
        stderr: '',
        stdout: JSON.stringify({ duplication: { enabled: true } }),
      }),
    runDuplicateCheck: () => {
      calls.push('duplication --fail-on-findings');
      return Promise.resolve({ exitCode: 0 });
    },
  });

  expect(result).toEqual({ exitCode: 0 });
  expect(calls).toEqual(['duplication --fail-on-findings']);
  expect(context.stdout).toEqual([]);
});

test('reports the explicit repository-owned disabled state without invoking duplication', async () => {
  const context = createContext();

  const result = await runFallowCheckAsync([], context, {
    readConfiguration: () =>
      Promise.resolve({
        exitCode: 0,
        stderr: '',
        stdout: JSON.stringify({ duplication: { enabled: false } }),
      }),
    runDuplicateCheck: () => {
      throw new Error('duplication must not run when duplication.enabled is false');
    },
  });

  expect(result).toEqual({ exitCode: 0 });
  expect(context.stdout).toEqual([
    'Fallow duplicate check skipped because duplication.enabled is false.\n',
  ]);
});

test('rejects invalid Fallow configuration instead of skipping duplicate validation', async () => {
  const context = createContext();

  const result = await runFallowCheckAsync([], context, {
    readConfiguration: () =>
      Promise.resolve({
        exitCode: 2,
        stderr: 'invalid configuration',
        stdout: '',
      }),
    runDuplicateCheck: () => {
      throw new Error('duplication must not run after invalid configuration');
    },
  });

  expect(result).toEqual({ exitCode: 2 });
  expect(context.stderr).toEqual(['invalid configuration\n']);
});

/*** Create a deterministic provider context that records Fallow command output. */
function createContext(): DevtoolsProviderCommandContext & { stderr: string[]; stdout: string[] } {
  const stderr: string[] = [];
  const stdout: string[] = [];
  return {
    cwd: '/tmp/fallow-fixture',
    env: {},
    stderr,
    stdout,
    writeStderr: (text) => stderr.push(text),
    writeStdout: (text) => stdout.push(text),
  };
}
