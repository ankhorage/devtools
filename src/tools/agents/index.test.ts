import { lstat, mkdir, mkdtemp, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import {
  inspectManagedFiles,
  syncManagedFiles,
} from '../../features/managed-files/managedFiles.js';

import { agentsManagedFiles } from './index.js';

const temporaryDirectories: string[] = [];
const WORKSPACE_LIFECYCLE_INSTRUCTIONS = [
  'authorized repository changes inside it are permitted.',
  'Deliver through the available authorized remote mechanism.',
  'agent-owned temporary Git checkouts and worktrees using',
  'platform-managed workspace, or rely on a fixed filesystem path.',
] as const;

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

test('managed AGENTS.md renders scope-frozen policy with repository identity', async () => {
  const target = await createTarget({
    description: 'Example package.',
    name: '@ankhorage/example',
  });

  expect(await syncManagedFiles(target, agentsManagedFiles, { dryRun: false })).toEqual([
    { action: 'created', relativePath: 'AGENTS.md' },
    { action: 'created', relativePath: 'CLAUDE.md' },
    { action: 'created', relativePath: 'GEMINI.md' },
  ]);
  const contents = await readFile(join(target, 'AGENTS.md'), 'utf8');
  expect(contents).toContain('Package: `@ankhorage/example`');
  expect(contents).toContain('Example package.');
  expect(contents).toContain("The user's current explicit");
  expect(contents).toContain('Only the current Ankhorage architecture is valid.');
  expect(contents).toContain('Previous tasks, conversations, reviews, acceptance criteria');
  expect(contents).toContain('Architecture and dependencies');
  expect(contents).toContain('No unpublished sibling sources');
  expect(contents).toContain('hidden organization-local state, or implicit deployment assumptions');
  expect(contents).not.toContain('architecture debt to remove, not');
  expect(contents).toContain('Agents are consumers of governance policy, not its owners.');
  expect(contents).toContain('`AGENTS.md` and `AGENTS.override.md`');
  expect(contents).toContain('Managed instruction generators');
  expect(contents).toContain('Managed-file ownership manifests and integrity hashes');
  expect(contents).toContain('Plugin activation settings');
  expect(contents).toContain('CI requirements and repository protection rules');
  expect(contents).toContain('Changes require explicit authorization for the specific governance');
  expect(contents).toContain('Never introduce alternative instruction files or overrides');
  expect((await lstat(join(target, 'CLAUDE.md'))).isSymbolicLink()).toBe(true);
  expect((await lstat(join(target, 'GEMINI.md'))).isSymbolicLink()).toBe(true);
  expect(await readlink(join(target, 'CLAUDE.md'))).toBe('AGENTS.md');
  expect(await readlink(join(target, 'GEMINI.md'))).toBe('AGENTS.md');
});

test('managed AGENTS.md preserves Next.js-owned instructions idempotently', async () => {
  const target = await createTarget({ dependencies: { next: '16.4.6' }, name: 'next-fixture' });
  const nextBlock = `<!-- BEGIN:nextjs-agent-rules -->\n\n## Next.js guidance\n\n<!-- END:nextjs-agent-rules -->`;
  await writeFile(join(target, 'AGENTS.md'), `${nextBlock}\n`);

  await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  expect(await readFile(join(target, 'AGENTS.md'), 'utf8')).toContain(nextBlock);
  expect(await syncManagedFiles(target, agentsManagedFiles, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: 'AGENTS.md' },
    { action: 'unchanged', relativePath: 'CLAUDE.md' },
    { action: 'unchanged', relativePath: 'GEMINI.md' },
  ]);
});

test('managed AGENTS.md preserves CRLF Next.js instructions through sync and status', async () => {
  const target = await createTarget({ dependencies: { next: '16.4.6' }, name: 'next-fixture' });
  const nextBlock = [
    '<!-- BEGIN:nextjs-agent-rules -->',
    '',
    '## Next.js guidance',
    '',
    '<!-- END:nextjs-agent-rules -->',
  ].join('\r\n');
  await writeFile(join(target, 'AGENTS.md'), `${nextBlock}\r\n`);

  await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  expect(await readFile(join(target, 'AGENTS.md'), 'utf8')).toContain(nextBlock);
  expect(await inspectManagedFiles(target, agentsManagedFiles)).toEqual([
    { relativePath: 'AGENTS.md', state: 'current' },
    { relativePath: 'CLAUDE.md', state: 'current' },
    { relativePath: 'GEMINI.md', state: 'current' },
  ]);
  expect(await syncManagedFiles(target, agentsManagedFiles, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: 'AGENTS.md' },
    { action: 'unchanged', relativePath: 'CLAUDE.md' },
    { action: 'unchanged', relativePath: 'GEMINI.md' },
  ]);
});

test('managed AGENTS.md includes scope, safety, testing, delivery and release rules', async () => {
  const target = await createTarget({ name: '@ankhorage/example' });
  await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  const contents = await readFile(join(target, 'AGENTS.md'), 'utf8');
  const requiredInstructions = [
    'Feature implementation is the default task mode.',
    'Agents are consumers of governance policy, not its owners.',
    'Ordinary implementation, bug fixing, review, validation, CI',
    'Canonical synchronization of unchanged, published governance',
    'STOP always means graceful stop:',
    'If implementation requires changes in another repository, STOP.',
    'Never add new dependencies without explicit user approval.',
    'Use `bun update` for authorized existing dependency updates.',
    'Use `--frozen-lockfile` for reproducible CI and release builds.',
    'Never directly edit generated or centrally managed files',
    'Database schema changes, data migrations, destructive operations,',
    'Do not initiate a security audit or security-hardening campaign',
    'Create new unit tests only.',
    'This list is exhaustive.',
    'Do not modify or extend non-unit tests without',
    'Never weaken assertions to conceal regressions or bypass existing required CI.',
    'Assign all issues and PRs to `artiphishle`.',
    'Never assign or request PR reviews from any user or team.',
    'Leave the requested reviewers list empty; report review readiness in the handoff.',
    'Verify the exact remote HEAD SHA.',
    'If remote persistence is technically impossible, preserve local work',
    ...WORKSPACE_LIFECYCLE_INSTRUCTIONS,
    'Read-only reviews report findings without creating commits.',
    'Never claim failing or unverified mandatory checks have passed.',
    'The release workflow regenerates documentation after the version bump.',
    'After Changeset creation, run `bun run devtools:format:apply`',
    'Include the Changeset file in formatting.',
    'Skill scripts must use TypeScript (`.ts`) and run with Bun.',
  ];
  for (const instruction of requiredInstructions) {
    expect(contents).toContain(instruction);
  }
  expect(contents).not.toContain('If the task scope expands');
  expect(contents).not.toContain('resolve every failure');
  expect(contents).not.toContain('bun run knip:test');
  expect(contents).not.toContain('and other quality checks');
  expect(contents).not.toContain('All security findings (P0–P3) are hard blockers.');
  expect(contents).not.toContain('Existing tests of all types may be executed');
  expect(contents).not.toContain('system `/tmp` path');
  expect(contents.match(/## GitHub task lifecycle and delivery/gu)).toHaveLength(1);
});

test('managed AGENTS.md synchronizes idempotently', async () => {
  const target = await createTarget({ name: '@ankhorage/example' });
  await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  expect(await syncManagedFiles(target, agentsManagedFiles, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: 'AGENTS.md' },
    { action: 'unchanged', relativePath: 'CLAUDE.md' },
    { action: 'unchanged', relativePath: 'GEMINI.md' },
  ]);
});

test('managed AGENTS.md renders the declared typecheck command', async () => {
  const checkTypesTarget = await createTarget({
    scripts: { 'check-types': 'tsc --noEmit', typecheck: 'tsc --noEmit' },
  });
  const typecheckTarget = await createTarget({ scripts: { typecheck: 'tsc --noEmit' } });
  const noTypecheckTarget = await createTarget({ scripts: { build: 'tsc' } });

  await Promise.all(
    [checkTypesTarget, typecheckTarget, noTypecheckTarget].map((target) =>
      syncManagedFiles(target, agentsManagedFiles, { dryRun: false }),
    ),
  );

  const [checkTypesContents, typecheckContents, noTypecheckContents] = await Promise.all(
    [checkTypesTarget, typecheckTarget, noTypecheckTarget].map((target) =>
      readFile(join(target, 'AGENTS.md'), 'utf8'),
    ),
  );
  expect(checkTypesContents).toContain('- `bun run check-types`');
  expect(checkTypesContents).not.toContain('- `bun run typecheck`');
  expect(typecheckContents).toContain('- `bun run typecheck`');
  expect(typecheckContents).not.toContain('- `bun run check-types`');
  expect(noTypecheckContents).not.toContain('bun run check-types');
  expect(noTypecheckContents).not.toContain('bun run typecheck');
});

test('managed AGENTS.md renders validated source metadata without consulting README content', async () => {
  const target = await createTarget({
    description: 'Generic manifest description.',
    name: '@ankhorage/example',
  });
  await writeRepositoryMetadata(target, 'source', {
    ...validMetadata,
    architecture: {
      invariants: ['Never execute repository-owned code.'],
      role: 'Tooling edge over authored metadata.',
    },
    audience: ['Maintainers [and] integrators.'],
    boundaries: ['Does not own _deployment_.'],
    responsibilities: ['Render canonical agent guidance.'],
    summary: 'Coordinates *trusted* <tasks>.',
    title: 'Example `tool`',
  });
  await writeFile(join(target, 'README.md'), 'README content must not become agent guidance.\n');

  await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  const contents = await readFile(join(target, 'AGENTS.md'), 'utf8');

  expect(contents).toMatch(/Title: Example \\`tool\\`/u);
  expect(contents).toContain('Coordinates \\*trusted\\* \\<tasks\\>.');
  expect(contents).toContain('- Maintainers \\[and\\] integrators.');
  expect(contents).toContain('## Scope and boundaries');
  expect(contents).toContain('- Does not own \\_deployment\\_.');
  expect(contents).toContain('Architecture role: Tooling edge over authored metadata.');
  expect(contents).toContain('- Never execute repository-owned code.');
  expect(contents).not.toContain('Generic manifest description.');
  expect(contents).not.toContain('README content must not become agent guidance.');
  expect(await syncManagedFiles(target, agentsManagedFiles, { dryRun: false })).toEqual([
    { action: 'unchanged', relativePath: 'AGENTS.md' },
    { action: 'unchanged', relativePath: 'CLAUDE.md' },
    { action: 'unchanged', relativePath: 'GEMINI.md' },
  ]);
});

test('managed AGENTS.md supports the canonical non-source metadata profile', async () => {
  const target = await createTarget({ name: 'configuration-repository' });
  await writeRepositoryMetadata(target, 'non-source', {
    ...validMetadata,
    kind: 'configuration',
    title: 'Configuration repository',
  });

  await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  expect(await readFile(join(target, 'AGENTS.md'), 'utf8')).toContain(
    'Title: Configuration repository',
  );
});

test('managed AGENTS.md rejects invalid present metadata instead of using the fallback', async () => {
  const target = await createTarget({
    description: 'Fallback must not hide invalid metadata.',
    name: '@ankhorage/example',
  });
  await mkdir(join(target, 'src/metadata'), { recursive: true });
  await writeFile(
    join(target, 'src/metadata/repository.json'),
    JSON.stringify({ ...validMetadata, boundaries: 'not-an-array' }),
  );

  let thrownError: unknown;
  try {
    await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  } catch (error) {
    thrownError = error;
  }
  if (!(thrownError instanceof Error)) {
    throw new Error('Expected invalid present metadata to fail managed AGENTS rendering.');
  }
  expect(thrownError.message).toContain(
    'Invalid repository metadata at src/metadata/repository.json',
  );
  expect(await Bun.file(join(target, 'AGENTS.md')).exists()).toBe(false);
});

test('managed AGENTS.md updates package identity and handles missing identity truthfully', async () => {
  const target = await createTarget({});
  await syncManagedFiles(target, agentsManagedFiles, { dryRun: false });
  expect(await readFile(join(target, 'AGENTS.md'), 'utf8')).toContain(
    'Package: `Package name not declared`',
  );

  await writeFile(
    join(target, 'package.json'),
    `${JSON.stringify({ description: 'New description.', name: '@ankhorage/new' }, null, 2)}\n`,
  );
  expect(await syncManagedFiles(target, agentsManagedFiles, { dryRun: true })).toEqual([
    { action: 'would-update', relativePath: 'AGENTS.md' },
    { action: 'unchanged', relativePath: 'CLAUDE.md' },
    { action: 'unchanged', relativePath: 'GEMINI.md' },
  ]);
});

async function createTarget(manifest: Record<string, unknown>): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-agents-');
  temporaryDirectories.push(target);
  await writeFile(join(target, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return target;
}

async function writeRepositoryMetadata(
  target: string,
  profile: 'non-source' | 'source',
  metadata: Record<string, unknown>,
): Promise<void> {
  const directory = profile === 'source' ? join(target, 'src/metadata') : join(target, 'metadata');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'repository.json'), `${JSON.stringify(metadata, null, 2)}\n`);
}

const validMetadata = {
  kind: 'tooling',
  purpose: 'Provide deterministic managed agent guidance.',
  schemaVersion: 1,
  summary: 'Coordinates repository automation.',
  title: 'Example tooling',
};
