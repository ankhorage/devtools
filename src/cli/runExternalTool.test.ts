import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'bun:test';

import { getDevtoolsToolCommand } from './commands.js';
import { runExternalToolWithDependencies } from './runExternalTool.js';

type FakeChildProcess = EventEmitter & {
  on(event: 'error', listener: (error: Error) => void): FakeChildProcess;
  on(
    event: 'exit',
    listener: (code: null | number, signal: NodeJS.Signals | null) => void,
  ): FakeChildProcess;
};

describe('runExternalTool', () => {
  it('preserves argv, cwd, env, and returns the child exit code', async () => {
    const spawnCalls: unknown[] = [];
    const result = await runExternalToolWithDependencies(
      getDevtoolsToolCommand('lint', 'check'),
      ['--max-warnings=0', 'src'],
      { cwd: '/tmp/devtools-fixture', env: { FOO: 'bar' } },
      {
        logError: () => undefined,
        resolveExecutionTarget: () =>
          Promise.resolve({ args: ['/tmp/eslint.js'], command: process.execPath, shell: false }),
        spawnProcess: (command, args, options) => {
          spawnCalls.push({ args, command, options });
          const child = new EventEmitter() as FakeChildProcess;
          queueMicrotask(() => child.emit('exit', 7, null));
          return child;
        },
      },
    );

    expect(result).toEqual({ exitCode: 7 });
    expect(spawnCalls).toEqual([
      {
        args: ['/tmp/eslint.js', '--max-warnings=0', 'src'],
        command: process.execPath,
        options: {
          cwd: '/tmp/devtools-fixture',
          env: { FOO: 'bar' },
          shell: false,
          stdio: 'inherit',
        },
      },
    ]);
  });

  it('fails cleanly when command resolution fails', async () => {
    const messages: string[] = [];
    const result = await runExternalToolWithDependencies(
      getDevtoolsToolCommand('lint', 'check'),
      ['.'],
      undefined,
      {
        logError: (message) => messages.push(message),
        resolveExecutionTarget: () => Promise.reject(new Error('missing eslint binary')),
        spawnProcess: () => {
          throw new Error('spawn should not run');
        },
      },
    );

    expect(result).toEqual({ exitCode: 1 });
    expect(messages).toEqual(['Failed to resolve eslint: missing eslint binary']);
  });
});
