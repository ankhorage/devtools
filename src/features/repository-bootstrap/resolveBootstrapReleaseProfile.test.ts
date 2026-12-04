import { expect, test } from 'bun:test';

import { resolveBootstrapReleaseProfile } from './resolveBootstrapReleaseProfile.js';

test('requires an explicit supported bootstrap release profile', () => {
  expect(() => resolveBootstrapReleaseProfile(undefined)).toThrow(
    'Supply --release-profile for a new package.',
  );
  expect(() => resolveBootstrapReleaseProfile('github')).toThrow(
    'Expected --release-profile to be npm or none.',
  );
  expect(resolveBootstrapReleaseProfile('npm')).toBe('npm');
  expect(resolveBootstrapReleaseProfile('none')).toBe('none');
});
