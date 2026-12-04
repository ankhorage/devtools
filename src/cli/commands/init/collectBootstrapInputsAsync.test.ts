import { expect, test } from 'bun:test';

import { collectBootstrapInputsAsync } from './collectBootstrapInputsAsync.js';

test('preserves explicit non-TTY bootstrap inputs without prompting', async () => {
  const inputs = {
    description: 'A non-interactive package',
    name: 'non-interactive-package',
    repository: 'ankhorage/non-interactive-package',
  };

  expect(await collectBootstrapInputsAsync(inputs, '/tmp/non-interactive-package')).toBe(inputs);
});

test('recognizes all inputs required for a fully specified invocation', async () => {
  const inputs = {
    'copyright-owner': 'Ankhorage',
    description: 'A package with every bootstrap input',
    keywords: 'bootstrap',
    kind: 'tooling',
    license: 'MIT',
    name: '@ankhorage/fully-specified',
    purpose: 'Exercise the explicit invocation boundary.',
    'release-profile': 'npm',
    repository: 'ankhorage/fully-specified',
    summary: 'Explicit inputs stay non-interactive.',
    title: 'Fully specified',
  };

  expect(await collectBootstrapInputsAsync(inputs, '/tmp/fully-specified')).toBe(inputs);
});
