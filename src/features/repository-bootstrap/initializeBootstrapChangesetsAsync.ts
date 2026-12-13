import { syncManagedFiles } from '../managed-files/managedFiles.js';

/*** Initialize the Changesets files without invoking the interactive upstream command. */
export async function initializeBootstrapChangesetsAsync(
  targetDirectory: string,
  baseBranch: string,
  dryRun: boolean,
  enabled: boolean,
) {
  if (!enabled) return [];
  const config = {
    $schema: 'https://unpkg.com/@changesets/config@4.0.1/schema.json',
    access: 'public',
    baseBranch,
    changelog: '@changesets/cli/changelog',
    commit: false,
    fixed: [],
    format: 'auto',
    ignore: [],
    linked: [],
    updateInternalDependencies: 'patch',
  };
  const readme = new URL(
    './default-files/README.md',
    import.meta.resolve('@changesets/cli/bin.js'),
  );
  return await syncManagedFiles(
    targetDirectory,
    [
      {
        contents: `${JSON.stringify(config, null, 2)}\n`,
        mode: 'create-only',
        relativePath: '.changeset/config.json',
      },
      {
        mode: 'create-only',
        relativePath: '.changeset/README.md',
        sourceUrl: readme,
      },
    ],
    { dryRun },
  );
}
