const REPLACED_SCRIPT_NAMES = new Set<string>([
  'changeset',
  'changeset:status',
  'format',
  'format:check',
  'knip',
  'knip:check',
  'lint',
  'lint:fix',
  'version-packages',
]);

const LEGACY_DEVTOOLS_SCRIPT_COMMANDS: Readonly<Record<string, readonly string[]>> = {
  changeset: ['ankhorage-changeset', 'changeset'],
  'changeset:status': [
    'ankhorage-changeset status --since=origin/main',
    'changeset status --since=origin/main',
  ],
  format: ['ankhorage-prettier --write .'],
  'format:check': ['ankhorage-prettier --check .'],
  knip: ['ankhorage-knip'],
  'knip:check': ['ankhorage-knip'],
  lint: ['ankhorage-eslint . --max-warnings=0'],
  'lint:fix': ['ankhorage-eslint . --fix --max-warnings=0'],
  'version-packages': ['ankhorage-changeset version', 'changeset version'],
} as const;

/*** Remove known Devtools delegates without deleting authored repository scripts. */
export function migrateLegacyDevtoolsScripts(
  scripts: Record<string, unknown>,
): Record<string, unknown> {
  const legacyCommands = new Map(Object.entries(LEGACY_DEVTOOLS_SCRIPT_COMMANDS));
  const conflicts = Object.entries(scripts)
    .filter(
      ([name, command]) =>
        REPLACED_SCRIPT_NAMES.has(name) &&
        (typeof command !== 'string' || !legacyCommands.get(name)?.includes(command)),
    )
    .map(([name]) => name);
  if (conflicts.length > 0) {
    throw new Error(
      `Repository-owned scripts conflict with the Devtools namespace migration: ${conflicts.join(', ')}. Rename or remove them before synchronizing.`,
    );
  }
  return Object.fromEntries(
    Object.entries(scripts).filter(([name]) => !REPLACED_SCRIPT_NAMES.has(name)),
  );
}
