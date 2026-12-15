import { expect, test } from 'bun:test';

import { workflowManagedFiles } from './index.js';

test('publishes through an explicit local Changesets CLI for Devtools and consumers', async () => {
  const release = await workflowManagedFiles[1].render?.('.');
  if (release === undefined) throw new Error('Expected the managed release workflow renderer.');

  expect(release).toContain("p.name === '@ankhorage/devtools'");
  expect(release).toContain('publish_command=(bun ./dist/cli/bin/changeset.js publish)');
  expect(release).toContain(
    'publish_command=(bun ./node_modules/.bin/ankh devtools changeset publish)',
  );
  expect(release).toContain('if ! "${publish_command[@]}"; then');
  expect(release).not.toContain('if ! ankh devtools changeset publish; then');
});
