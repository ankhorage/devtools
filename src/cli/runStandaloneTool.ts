import { type DevtoolsToolName, getDevtoolsToolCommand } from './commands.js';
import { runChangesetAsync } from './runChangesetAsync.js';
import { type DevtoolsRunResult, runExternalTool } from './runExternalTool.js';

export async function runStandaloneTool(
  toolName: DevtoolsToolName,
  argv: readonly string[],
): Promise<DevtoolsRunResult> {
  const operation = argv.at(0);
  const args = argv.slice(1);
  if (operation === undefined) {
    console.error(`Usage: ankhorage-${toolName} <operation> [arguments]`);
    return { exitCode: 1 };
  }

  const command = getDevtoolsToolCommand(toolName, operation);
  if (toolName === 'changeset') return await runChangesetAsync([...command.defaultArgs, ...args]);
  return await runExternalTool(command, [...command.defaultArgs, ...args]);
}
