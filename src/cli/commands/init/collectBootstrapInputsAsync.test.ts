import { expect, test } from 'bun:test';

import prompts from 'prompts';

import { repositoryMetadataKinds } from '../../../constants/repositoryMetadataKinds.js';

import { collectBootstrapInputsAsync } from './collectBootstrapInputsAsync.js';
import { resolveBootstrapProjectType } from './resolveApplicationBootstrap.js';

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
    'package',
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
    { title: 'Explicit title', 'ui-framework': 'zora' },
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

test('derives the suggested package name from an explicit --repository identity', async () => {
  prompts.inject([
    undefined, // name: accepts the default derived from --repository
    'My Repo',
    'myorg',
    'A repo.',
    'package',
    'library',
    'myrepo',
    'MIT',
    'myorg',
    'npm',
    undefined, // github-visibility: accepts the private default
    undefined, // repository mode: accepts the local-only default
    true,
  ]);

  const collected = await collectBootstrapInputsAsync(
    { repository: 'myorg/myrepo' },
    '/tmp/myrepo',
    true,
  );

  expect(collected.name).toBe('@myorg/myrepo');
  expect(collected.repository).toBe('myorg/myrepo');
  expect(collected['github-visibility']).toBe('private');
  expect(collected['reconcile-github']).toBe(false);
  expect(collected['publish-initial-git']).toBe(false);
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
    'package',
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

test('selects a website application independently of the package project type', async () => {
  prompts.inject([
    '@ankhorage/site',
    'Site',
    'ankhorage',
    'ankhorage/site',
    'A site.',
    'application',
    'website',
    'zora',
    'none',
    'site',
    'MIT',
    'ankhorage',
    'none',
    'private',
    'local',
    true,
  ]);

  const collected = await collectBootstrapInputsAsync({}, '/tmp/site', true);

  expect(collected).toMatchObject({ kind: 'website', 'project-type': 'application' });
  expect(collected['application-target']).toBe('universal-expo');
  expect(collected['ui-framework']).toBe('zora');
});

test('keeps an explicit project type and defaults the kind from it', async () => {
  prompts.inject([
    '@ankhorage/tool',
    'Tool',
    'ankhorage',
    'ankhorage/tool',
    'A tool.',
    'tool',
    'MIT',
    'ankhorage',
    'none',
    'private',
    'local',
    true,
  ]);

  const collected = await collectBootstrapInputsAsync(
    { kind: 'website', 'project-type': 'package' },
    '/tmp/tool',
    true,
  );

  expect(collected).toMatchObject({ kind: 'website', 'project-type': 'package' });
  expect(collected['application-target']).toBeUndefined();
});

test('resolves the project type from its own argument, defaulting to application regardless of repository kind', () => {
  expect(resolveBootstrapProjectType({ kind: 'application', 'project-type': 'package' })).toBe(
    'package',
  );
  expect(resolveBootstrapProjectType({ kind: 'library', 'project-type': 'application' })).toBe(
    'application',
  );
  expect(resolveBootstrapProjectType({ kind: 'application' })).toBe('application');
  expect(resolveBootstrapProjectType({ kind: 'library' })).toBe('application');
  expect(() => resolveBootstrapProjectType({ 'project-type': 'site' })).toThrow('--project-type');
});
