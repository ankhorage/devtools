import { expect, test } from 'bun:test';

import { workflowManagedFiles } from './index.js';

test('renders only Node 24-native GitHub Actions in canonical workflow lanes', async () => {
  const [ciDefinition, releaseDefinition] = workflowManagedFiles;
  const ci = await ciDefinition.render?.('.');
  const release = await releaseDefinition.render?.('.');
  if (ci === undefined || release === undefined)
    throw new Error('Expected managed workflow renderers.');

  for (const workflow of [ci, release]) {
    expect(workflow).toContain('actions/checkout@v7');
    expect(workflow).toContain('actions/setup-node@v7');
    expect(workflow).not.toContain('actions/checkout@v4');
    expect(workflow).not.toContain('actions/setup-node@v4');
  }
  expect(release).toContain(
    'actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc',
  );
});
