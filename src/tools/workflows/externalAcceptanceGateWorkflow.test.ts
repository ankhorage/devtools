import { expect, test } from 'bun:test';

import { workflowManagedFiles } from './index.js';

test('managed release gates publication on external acceptance of the candidate', async () => {
  const release = await workflowManagedFiles
    .find(({ relativePath }) => relativePath === '.github/workflows/release.yml')
    ?.render?.('.');
  if (release === undefined) throw new Error('Missing managed release workflow renderer.');
  const position = (name: string) => release.indexOf('- name: ' + name);
  const gate = position('Require successful external acceptance');

  expect(release).toContain('  actions: read');
  expect(release).toContain('ankhorage-ci-impact verify-release');
  expect(gate).toBeGreaterThan(position('Acknowledge immutable pre-publish release-wave snapshot'));
  expect(gate).toBeGreaterThan(position('Verify standalone packed install'));
  expect(gate).toBeLessThan(position('Commit verified release candidate'));
  expect(gate).toBeLessThan(position('Publish unpublished packages'));
});

test('managed release skips the external acceptance gate for published recoveries only', async () => {
  const release = await workflowManagedFiles
    .find(({ relativePath }) => relativePath === '.github/workflows/release.yml')
    ?.render?.('.');
  if (release === undefined) throw new Error('Missing managed release workflow renderer.');

  expect(release).toContain(
    "- name: Require successful external acceptance\n        if: hashFiles('.changeset/config.json') != '' && steps.published-release-recovery.outputs.recovery != 'true'\n",
  );
});
