import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import type { DevtoolsExternalCommandDefinition } from './commands.js';
import { formatCliError } from './formatCliError.js';

const require = createRequire(import.meta.url);

export interface DevtoolsRunResult {
  readonly exitCode: number;
}

export interface DevtoolsCapturedRunResult extends DevtoolsRunResult {
  readonly stderr: string;
  readonly stdout: string;
}

interface DevtoolsRunnerOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}

interface ResolvedExecutionTarget {
  readonly args: readonly string[];
  readonly command: string;
  readonly shell: boolean;
}

const executeFileAsync = promisify(execFile);

interface SpawnedProcess {
  on(event: 'error', listener: (error: Error) => void): SpawnedProcess;
  on(
    event: 'exit',
    listener: (code: null | number, signal: NodeJS.Signals | null) => void,
  ): SpawnedProcess;
}

type SpawnProcess = (
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly shell: boolean;
    readonly stdio: 'inherit';
  },
) => SpawnedProcess;

interface DevtoolsRunnerDependencies {
  readonly spawnProcess: SpawnProcess;
  readonly logError: (message: string) => void;
  readonly resolveExecutionTarget: (
    command: DevtoolsExternalCommandDefinition,
  ) => Promise<ResolvedExecutionTarget>;
}

const defaultRunnerDependencies: DevtoolsRunnerDependencies = {
  resolveExecutionTarget,
  logError: (message) => {
    console.error(message);
  },
  spawnProcess: (command, args, options) => spawn(command, args, options),
};

export async function runExternalTool(
  command: DevtoolsExternalCommandDefinition,
  argv: readonly string[],
  options?: DevtoolsRunnerOptions,
): Promise<DevtoolsRunResult> {
  return await runExternalToolWithDependencies(command, argv, options, defaultRunnerDependencies);
}

export async function runExternalToolWithDependencies(
  command: DevtoolsExternalCommandDefinition,
  argv: readonly string[],
  options: DevtoolsRunnerOptions | undefined,
  dependencies: DevtoolsRunnerDependencies,
): Promise<DevtoolsRunResult> {
  let executionTarget: ResolvedExecutionTarget;

  try {
    executionTarget = await dependencies.resolveExecutionTarget(command);
  } catch (error) {
    dependencies.logError(`Failed to resolve ${command.binName}: ${formatCliError(error)}`);
    return { exitCode: 1 };
  }

  const cwd = options?.cwd ?? process.cwd();
  const env = options?.env ?? process.env;

  return await new Promise<DevtoolsRunResult>((resolveResult) => {
    let settled = false;

    const settle = (result: DevtoolsRunResult) => {
      if (settled) {
        return;
      }

      settled = true;
      resolveResult(result);
    };

    const child = dependencies.spawnProcess(
      executionTarget.command,
      [...executionTarget.args, ...argv],
      {
        cwd,
        env,
        shell: executionTarget.shell,
        stdio: 'inherit',
      },
    );

    child.on('error', (error) => {
      dependencies.logError(`Failed to start ${command.binName}: ${formatCliError(error)}`);
      settle({ exitCode: 1 });
    });

    child.on('exit', (code, signal) => {
      if (signal !== null) {
        dependencies.logError(`${command.binName} exited with signal ${signal}.`);
        settle({ exitCode: 1 });
        return;
      }

      settle({ exitCode: code ?? 1 });
    });
  });
}

/*** Run one bundled external tool while retaining its output for Devtools-owned orchestration. */
export async function runExternalToolCapturingOutput(
  command: DevtoolsExternalCommandDefinition,
  argv: readonly string[],
  options?: DevtoolsRunnerOptions,
): Promise<DevtoolsCapturedRunResult> {
  try {
    const target = await resolveExecutionTarget(command);
    const result = await executeFileAsync(target.command, [...target.args, ...argv], {
      cwd: options?.cwd ?? process.cwd(),
      env: options?.env ?? process.env,
    });
    return { exitCode: 0, stderr: result.stderr, stdout: result.stdout };
  } catch (error) {
    if (isExecutionError(error)) {
      return {
        exitCode: error.code ?? 1,
        stderr: error.stderr,
        stdout: error.stdout,
      };
    }
    throw error;
  }
}

async function resolveExecutionTarget(
  command: DevtoolsExternalCommandDefinition,
): Promise<ResolvedExecutionTarget> {
  const binPath = await readPackageBinPath(command.packageName, command.binName);
  if (await shouldExecuteWithNode(binPath)) {
    return {
      args: [binPath],
      command: process.execPath,
      shell: false,
    };
  }

  return {
    args: [],
    command: binPath,
    shell: process.platform === 'win32',
  };
}

/*** Identify the process error shape emitted when a captured external tool exits unsuccessfully. */
function isExecutionError(
  error: unknown,
): error is { readonly stderr: string; readonly stdout: string; readonly code?: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'stderr' in error &&
    'stdout' in error &&
    typeof error.stderr === 'string' &&
    typeof error.stdout === 'string'
  );
}

function findPackageJsonPath(packageName: string): string {
  let currentDirectory = dirname(resolvePackageEntry(packageName));

  while (currentDirectory !== dirname(currentDirectory)) {
    const packageJsonPath = join(currentDirectory, 'package.json');

    if (existsSync(packageJsonPath)) {
      return packageJsonPath;
    }

    currentDirectory = dirname(currentDirectory);
  }

  throw new Error(`Could not find package metadata for ${packageName}.`);
}

/*** Resolve a package root when available, otherwise use its explicitly exported metadata entrypoint. */
function resolvePackageEntry(packageName: string): string {
  try {
    return require.resolve(packageName);
  } catch {
    return require.resolve(`${packageName}/package.json`);
  }
}

async function readPackageBinPath(packageName: string, binName: string): Promise<string> {
  const packageJsonPath = findPackageJsonPath(packageName);
  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as unknown;

  if (!isRecord(packageJson)) {
    throw new Error(`Package metadata for ${packageName} is not an object.`);
  }

  const { bin } = packageJson;
  let relativeBinPath: string | undefined;

  if (typeof bin === 'string') {
    relativeBinPath = bin;
  } else if (isRecord(bin)) {
    const namedBin = new Map(Object.entries(bin)).get(binName);
    if (typeof namedBin === 'string') {
      relativeBinPath = namedBin;
    }
  }

  if (relativeBinPath === undefined) {
    throw new Error(`Package ${packageName} does not expose a ${binName} binary.`);
  }

  return resolve(dirname(packageJsonPath), relativeBinPath);
}

async function shouldExecuteWithNode(binPath: string): Promise<boolean> {
  const extension = extname(binPath).toLowerCase();
  if (extension === '.cjs' || extension === '.js' || extension === '.mjs') {
    return true;
  }

  const firstLine = (await readFile(binPath, 'utf8')).split('\n', 1)[0] ?? '';
  return firstLine.startsWith('#!') && firstLine.includes('node');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
