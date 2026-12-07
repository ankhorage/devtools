import { expect, test } from 'bun:test';
import prompts from 'prompts';

import { repositoryMetadataKinds } from '../../../constants/repositoryMetadataKinds.js';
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

test('collects a single description, a selected kind and skips application questions for packages', async () => {
  prompts.inject([
    '@ankhorage/notification',
    'Ankhorage Notification',
    'ankhorage',
    'ankhorage/notification',
    'Unified notification infrastructure.',
    'library',
    'notification, typescript',
    'MIT',
    'ankhorage',
    'npm',
    'public',
    'local',
    true,
  ]);

  const collected = await collectBootstrapInputsAsync({}, '/tmp/notification', true);

  expect(collected).toMatchObject({
    description: 'Unified notification infrastructure.',
    kind: 'library',
    name: '@ankhorage/notification',
    'publish-initial-git': false,
    'reconcile-github': false,
    title: 'Ankhorage Notification',
  });
  expect(collected.summary).toBeUndefined();
  expect(collected.purpose).toBeUndefined();
  expect(collected['application-target']).toBeUndefined();
  expect(collected['ui-framework']).toBeUndefined();
});

test('asks application questions, skips the single target menu, and preserves explicit arguments', async () => {
  prompts.inject([
    '@ankhorage/shop',
    'ankhorage',
    'ankhorage/shop',
    'A shop.',
    'application',
    'none',
    'shop',
    'MIT',
    'ankhorage',
    'none',
    'private',
    'local',
    true,
  ]);

  const collected = await collectBootstrapInputsAsync(
    { 'ui-framework': 'zora', title: 'Explicit title' },
    '/tmp/shop',
    true,
  );

  expect(collected['application-target']).toBe('universal-expo');
  expect(collected['ui-framework']).toBe('zora');
  expect(collected.title).toBe('Explicit title');
});

test('offers the canonical kinds with application as the default selection', () => {
  expect(repositoryMetadataKinds).toEqual([
    'adapter',
    'application',
    'configuration',
    'contract',
    'infrastructure',
    'library',
    'tooling',
    'website',
  ]);
});

test('cancels without collecting a plan when a prompt is cancelled', async () => {
  prompts.inject([new Error('cancelled')]);

  const error = await collectBootstrapInputsAsync({}, '/tmp/cancelled', true).then(
    () => undefined,
    (reason: unknown) => reason,
  );

  expect(error).toEqual(new Error('Bootstrap cancelled.'));
});

test('rejects declining the final confirmation', async () => {
  prompts.inject([
    '@ankhorage/declined',
    'Declined',
    'ankhorage',
    'ankhorage/declined',
    'Declined.',
    'tooling',
    'declined',
    'MIT',
    'ankhorage',
    'none',
    'private',
    'local',
    false,
  ]);

  const error = await collectBootstrapInputsAsync({}, '/tmp/declined', true).then(
    () => undefined,
    (reason: unknown) => reason,
  );

  expect(error).toEqual(new Error('Bootstrap cancelled.'));
});
