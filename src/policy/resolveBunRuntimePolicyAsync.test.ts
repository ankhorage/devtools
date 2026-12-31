import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import { assertToolchainVersions } from '../tools/package/assertToolchainVersions.js';
import {
  applyManagedPackageContract,
  inspectPackageManifest,
  syncPackageManifest,
} from '../tools/package/index.js';
import { workflowManagedFiles } from '../tools/workflows/index.js';

import { resolveBunRuntimePolicyAsync } from './resolveBunRuntimePolicyAsync.js';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map(async (directory) => await rm(directory, { force: true, recursive: true })),
  );
});

test('uses a validated owner candidate for package and workflow rendering', async () => {
  const published = REPOSITORY_RULE_METADATA.runtime.bun;
  const version = published.version.replace(/\d+$/u, (patch) => String(Number(patch) + 1));
  const typesRange = `^${version}`;
  const directory = await createRepository('@ankhorage/rules-repository', version, typesRange);
  const policy = await resolveBunRuntimePolicyAsync(directory);
  expect(policy).toEqual({ packageManager: `bun@${version}`, typesRange, version });
  const manifest = {
    name: '@ankhorage/rules-repository',
    packageManager: `bun@${version}`,
    devDependencies: { '@types/bun': typesRange },
  };
  assertToolchainVersions(manifest, '2.3.4', policy);
  expect(applyManagedPackageContract(manifest, '2.3.4', false, policy).packageManager).toBe(
    `bun@${version}`,
  );
  expect((await syncPackageManifest(directory, '2.3.4', { dryRun: false })).action).toBe('updated');
  expect((await inspectPackageManifest(directory, '2.3.4')).state).toBe('current');
  const ci = await workflowManagedFiles[0].render?.(directory);
  expect(ci).toContain(`bun-version: '${version}'`);
});

test('keeps published policy for consumers even when their manifest declares a newer Bun', async () => {
  const published = REPOSITORY_RULE_METADATA.runtime.bun;
  const directory = await createRepository('consumer', published.version, published.typesRange);
  expect(await resolveBunRuntimePolicyAsync(directory)).toEqual(published);
  expect(await workflowManagedFiles[0].render?.(directory)).toContain(
    `bun-version: '${published.version}'`,
  );
});

test('rejects an owner source and manifest disagreement', async () => {
  const published = REPOSITORY_RULE_METADATA.runtime.bun;
  const directory = await createRepository(
    '@ankhorage/rules-repository',
    published.version,
    published.typesRange,
  );
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({
      name: '@ankhorage/rules-repository',
      packageManager: 'bun@0.0.0',
      devDependencies: { '@types/bun': published.typesRange },
    }),
  );
  await expect(resolveBunRuntimePolicyAsync(directory)).rejects.toThrow('must match');
});

test('rejects an owner candidate below the published floor', async () => {
  const directory = await createRepository('@ankhorage/rules-repository', '0.0.1', '^0.0.1');
  await expect(resolveBunRuntimePolicyAsync(directory)).rejects.toThrow('cannot lower');
});

/*** Create a minimal owner public entrypoint and package manifest for a policy unit test. */
async function createRepository(
  name: string,
  version: string,
  typesRange: string,
): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'devtools-bun-owner-'));
  directories.push(directory);
  await mkdir(join(directory, 'src'));
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({
      name,
      packageManager: `bun@${version}`,
      devDependencies: { '@types/bun': typesRange },
    }),
  );
  await writeFile(
    join(directory, 'src/index.ts'),
    `export const REPOSITORY_RULE_METADATA = { runtime: { bun: { version: '${version}', packageManager: 'bun@${version}', typesRange: '${typesRange}' } } } as const;\n`,
  );
  return directory;
}
