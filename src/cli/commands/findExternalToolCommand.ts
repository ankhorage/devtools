import type { DevtoolsExternalCommandDefinition, DevtoolsToolName } from '../commands.js';
import { getDevtoolsCommands } from '../commands.js';

/*** Find one external-tool command by its tool and operation names. */
export function findExternalToolCommand(
  toolName: DevtoolsToolName,
  operation: string,
): DevtoolsExternalCommandDefinition {
  const command = getDevtoolsCommands().find(
    (entry) =>
      entry.kind === 'external' && entry.toolName === toolName && entry.path.at(1) === operation,
  );
  if (command?.kind === 'external') return command;
  throw new Error(`Unknown devtools tool command: ${toolName} ${operation}`);
}
