import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import { workflowManagedFiles } from '../tools/workflows/index.js';
import { readCurrentDoctorVersion } from '../tools/workflows/readCurrentDoctorVersion.js';

import { synchronizeRenovateOwnerAsync } from './synchronizeRenovateOwnerAsync.js';

const temporaryDirectories: string[] = [];
const managedPaths = [
  'package.json',
  'bun.lock',
  '.github/workflows/ci.yml',
  '.github/workflows/release.yml',
  '.github/workflows/renovate.yml',
] as const;

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

describe('Devtools Renovate owner synchronization', () => {
  test('regenerates owner artifacts without a generated README and is byte-stable', async () => {
    const target = await createTarget();
    const unrelatedPath = join(target, 'notes.txt');
    await writeFile(unrelatedPath, 'leave me alone\n');

    await synchronizeRenovateOwnerAsync('sync', target, { runLockfileAsync });
    const first = await readManagedContents(target);

    await assertManagedWorkflowPolicy(target, first);
    expect(await readFile(unrelatedPath, 'utf8')).toBe('leave me alone\n');

    await synchronizeRenovateOwnerAsync('sync', target, { runLockfileAsync });
    expect(await readManagedContents(target)).toEqual(first);
    await synchronizeRenovateOwnerAsync('status', target, { runLockfileAsync });
  });

  test('status rejects stale owner artifacts', async () => {
    const target = await createTarget();
    await synchronizeRenovateOwnerAsync('sync', target, { runLockfileAsync });
    await writeFile(
      join(target, 'package.json'),
      `${JSON.stringify({
        devDependencies: { '@ankhorage/doctor': readCurrentDoctorVersion() },
        name: '@ankhorage/devtools',
      })}\n`,
    );

    await expect(
      synchronizeRenovateOwnerAsync('status', target, { runLockfileAsync }),
    ).rejects.toThrow('Stale Devtools owner policy artifacts: package.json');
  });

  test('status does not reconcile the lockfile', async () => {
    const target = await createTarget();
    await synchronizeRenovateOwnerAsync('sync', target, { runLockfileAsync });
    const operations: string[] = [];

    await synchronizeRenovateOwnerAsync('status', target, {
      runLockfileAsync: (operation) => {
        operations.push(operation);
        return Promise.resolve();
      },
    });

    expect(operations).toEqual([]);
  });
});

test('preserves the Renovate-managed workflow release during owner synchronization', async () => {
  const target = await createTarget();
  await synchronizeRenovateOwnerAsync('sync', target, { runLockfileAsync });
  const workflowPath = join(target, '.github/workflows/renovate.yml');
  const workflow = await readFile(workflowPath, 'utf8');
  const preservedDigest = 'f'.repeat(40);
  await writeFile(
    workflowPath,
    workflow.replace(/(changeset\.yml@)[0-9a-f]{40}/u, `$1${preservedDigest}`),
  );

  await synchronizeRenovateOwnerAsync('sync', target, { runLockfileAsync });
  await synchronizeRenovateOwnerAsync('status', target, { runLockfileAsync });
  expect(await readFile(workflowPath, 'utf8')).toContain(`changeset.yml@${preservedDigest}`);
});

test('renders the Doctor pin from the synchronized target manifest', async () => {
  const target = await createTarget('9.8.7');

  await synchronizeRenovateOwnerAsync('sync', target, { runLockfileAsync });
  const { ci, release } = await readManagedContents(target);

  for (const workflow of [ci, release]) {
    expect(workflow).toContain('@ankhorage/doctor@9.8.7 validate');
    expect(workflow).not.toContain(`@ankhorage/doctor@${readCurrentDoctorVersion()} validate`);
  }
  await synchronizeRenovateOwnerAsync('status', target, { runLockfileAsync });
});

async function createTarget(doctorVersion = readCurrentDoctorVersion()): Promise<string> {
  const target = await mkdtemp(join(tmpdir(), 'devtools-owner-'));
  temporaryDirectories.push(target);
  await writeFile(
    join(target, 'package.json'),
    `${JSON.stringify(
      {
        devDependencies: {
          '@ankhorage/doctor': doctorVersion,
          '@types/bun': '^0.0.0',
          typescript: '^5.9.3',
        },
        name: '@ankhorage/devtools',
        packageManager: 'bun@0.0.0',
      },
      null,
      2,
    )}\n`,
  );
  await mkdir(join(target, 'src'));
  return target;
}

async function assertCanonicalCiParity(target: string, ci: string): Promise<void> {
  const canonicalCiDefinition = workflowManagedFiles.find(
    ({ relativePath }) => relativePath === '.github/workflows/ci.yml',
  );
  if (canonicalCiDefinition?.render === undefined) {
    throw new Error('The canonical CI workflow definition must be renderable.');
  }

  expect(ci).toBe(await canonicalCiDefinition.render(target));
  expect(ci).toContain(REPOSITORY_RULE_METADATA.atlasAudit.command);
  expect(ci).toContain(
    `if: always() && hashFiles('${REPOSITORY_RULE_METADATA.atlasAudit.artifactPath}') != ''`,
  );
  expect(ci).toContain(`name: ${REPOSITORY_RULE_METADATA.atlasAudit.artifactName}`);
  expect(ci).toContain(`path: ${REPOSITORY_RULE_METADATA.atlasAudit.artifactPath}`);
}

async function assertManagedWorkflowPolicy(
  target: string,
  contents: Awaited<ReturnType<typeof readManagedContents>>,
): Promise<void> {
  expect(JSON.parse(contents.packageJson)).toMatchObject({
    devDependencies: {
      '@types/bun': REPOSITORY_RULE_METADATA.runtime.bun.typesRange,
      typescript: '^5.9.3',
    },
    packageManager: REPOSITORY_RULE_METADATA.runtime.bun.packageManager,
  });
  expect(contents.ci).toContain(`bun-version: '${REPOSITORY_RULE_METADATA.runtime.bun.version}'`);
  await assertCanonicalCiParity(target, contents.ci);
  expect(contents.ci).toContain('node ./dist/cli/bin/apm-release.js validate . --allow-owner-code');
  expect(contents.release).toContain(
    `bun-version: '${REPOSITORY_RULE_METADATA.runtime.bun.version}'`,
  );
  expect(contents.release).toContain('node ./dist/cli/bin/apm-release.js sync .');
  expect(contents.release).toContain('node ./dist/cli/bin/structure.js build .');
  expect(contents.renovate).toMatch(
    /changeset\.yml@[0-9a-f]{40} # renovate: workflow=v\d+\.\d+\.\d+/u,
  );
}

async function readManagedContents(target: string): Promise<{
  readonly bunLock: string;
  readonly ci: string;
  readonly packageJson: string;
  readonly release: string;
  readonly renovate: string;
}> {
  const [packageJson, bunLock, ci, release, renovate] = await Promise.all(
    managedPaths.map(async (relativePath) => await readFile(join(target, relativePath), 'utf8')),
  );
  return { bunLock, ci, packageJson, release, renovate };
}

async function runLockfileAsync(operation: 'status' | 'sync', target: string): Promise<void> {
  if (operation === 'sync') await writeFile(join(target, 'bun.lock'), 'stable lockfile\n');
}
