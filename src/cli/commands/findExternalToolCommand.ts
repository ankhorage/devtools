import type { DevtoolsExternalCommandDefinition, DevtoolsToolName } from '../commands.js';
import { getDevtoolsCommands } from '../commands.js';

/*** Find an external-tool command by its tool and optional operation names. */
export function findExternalToolCommand(
  toolName: DevtoolsToolName,
  operation?: string,
): DevtoolsExternalCommandDefinition {
  const command = getDevtoolsCommands().find(
    (entry) =>
      entry.kind === 'external' &&
      entry.toolName === toolName &&
      (operation === undefined ? entry.path.length === 1 : entry.path.at(1) === operation),
  );
  if (command?.kind === 'external') return command;
  throw new Error(
    `Unknown devtools tool command: ${toolName}${operation === undefined ? '' : ` ${operation}`}`,
  );
}
