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
