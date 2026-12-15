import type { Capability } from '@ankhorage/contracts/capability';

import type { DevtoolsExternalCommandDefinition, DevtoolsToolName } from '../commands.js';

/*** Create one command descriptor for a bundled external development tool. */
export function externalToolCommands(
  path: DevtoolsExternalCommandDefinition['path'],
  toolName: DevtoolsToolName,
  capability: Capability['id'],
  summary: string,
  defaultArgs: readonly string[],
): DevtoolsExternalCommandDefinition {
  return {
    ...toolDetails(toolName),
    capability,
    defaultArgs,
    kind: 'external',
    path,
    summary,
    toolName,
  };
}

/*** Resolve immutable binary metadata without dynamically indexing an object from CLI input. */
function toolDetails(
  toolName: DevtoolsToolName,
): Pick<DevtoolsExternalCommandDefinition, 'binName' | 'packageName'> {
  switch (toolName) {
    case 'changeset':
      return { binName: 'changeset', packageName: '@changesets/cli' };
    case 'format':
      return { binName: 'prettier', packageName: 'prettier' };
    case 'fallow':
      return { binName: 'fallow', packageName: 'fallow' };
    case 'knip':
      return { binName: 'knip', packageName: 'knip' };
    case 'lint':
      return { binName: 'eslint', packageName: 'eslint' };
  }
}
