import type { DevtoolsCommandDefinition } from '../commands.js';
import { getDevtoolsCommands } from '../commands.js';

/*** Find one provider command from its complete CLI path. */
export function findDevtoolsCommandByPath(
  path: readonly string[],
): DevtoolsCommandDefinition | null {
  return (
    getDevtoolsCommands().find(
      (command) =>
        command.path.length === path.length &&
        command.path.every((segment, index) => segment === path.at(index)),
    ) ?? null
  );
}
