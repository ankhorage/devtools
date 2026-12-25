import type { DevtoolsProviderCommandContext } from '../../../types/provider-command.js';
import { getDevtoolsToolCommand } from '../../commands.js';
import {
  type DevtoolsCapturedRunResult,
  type DevtoolsRunResult,
  runExternalTool,
  runExternalToolCapturingOutput,
} from '../../runExternalTool.js';

interface FallowCheckDependencies {
  readonly readConfiguration: (
    context: DevtoolsProviderCommandContext,
  ) => Promise<DevtoolsCapturedRunResult>;
  readonly runDuplicateCheck: (
    context: DevtoolsProviderCommandContext,
  ) => Promise<DevtoolsRunResult>;
}

const fallowCheckDependencies: FallowCheckDependencies = {
  readConfiguration: async (context) =>
    await runExternalToolCapturingOutput(
      getDevtoolsToolCommand('fallow', 'check'),
      ['config', 'show', '--format', 'json', '--quiet'],
      { cwd: context.cwd, env: { ...context.env } },
    ),
  runDuplicateCheck: async (context) =>
    await runExternalTool(
      getDevtoolsToolCommand('fallow', 'check'),
      ['duplication', '--fail-on-findings'],
      { cwd: context.cwd, env: { ...context.env } },
    ),
};

/*** Validate effective Fallow configuration before enforcing its duplicate-code gate. */
export async function runFallowCheckAsync(
  argv: readonly string[],
  context: DevtoolsProviderCommandContext,
  dependencies: FallowCheckDependencies = fallowCheckDependencies,
): Promise<DevtoolsRunResult> {
  if (argv.length > 0) {
    context.writeStderr('Usage: ankh devtools fallow check\n');
    return { exitCode: 1 };
  }

  const configuration = await dependencies.readConfiguration(context);
  if (configuration.exitCode !== 0) {
    writeConfigurationFailure(context, configuration);
    return { exitCode: configuration.exitCode };
  }

  const enabled = parseDuplicatesEnabled(configuration.stdout);
  if (enabled === null) {
    context.writeStderr('Fallow returned an invalid resolved configuration.\n');
    return { exitCode: 1 };
  }
  if (!enabled) {
    context.writeStdout('Fallow duplicate check skipped because duplication.enabled is false.\n');
    return { exitCode: 0 };
  }

  return await dependencies.runDuplicateCheck(context);
}

/*** Preserve Fallow's own configuration diagnostics when validation rejects repository input. */
function writeConfigurationFailure(
  context: DevtoolsProviderCommandContext,
  configuration: DevtoolsCapturedRunResult,
): void {
  const output = `${configuration.stdout}${configuration.stderr}`;
  context.writeStderr(
    output === ''
      ? 'Fallow configuration validation failed.\n'
      : output.endsWith('\n')
        ? output
        : `${output}\n`,
  );
}

/*** Read the required duplicate-analysis switch from Fallow's resolved configuration output. */
function parseDuplicatesEnabled(output: string): boolean | null {
  try {
    const parsed = JSON.parse(output) as unknown;
    if (!isRecord(parsed) || !isRecord(parsed.duplication)) return null;
    return typeof parsed.duplication.enabled === 'boolean' ? parsed.duplication.enabled : null;
  } catch {
    return null;
  }
}

/*** Distinguish a JSON object from parsed scalar configuration output. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
