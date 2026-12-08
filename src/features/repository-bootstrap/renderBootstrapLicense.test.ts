import { expect, test } from 'bun:test';

import { renderBootstrapLicense } from './renderBootstrapLicense.js';

test.each(['MIT', 'Apache-2.0', 'ISC'])(
  'renders the %s SPDX template with the explicit copyright owner',
  (identifier) => {
    expect(renderBootstrapLicense(identifier, 'Example Owner')).toContain('Example Owner');
  },
);

test('requires an explicit template for unsupported license identifiers', () => {
  expect(renderBootstrapLicense('BSD-3-Clause', 'Example Owner')).toBeUndefined();
});
