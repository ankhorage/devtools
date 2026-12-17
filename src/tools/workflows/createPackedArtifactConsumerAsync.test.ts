import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { artifactReleaseDescriptor } from './createArtifactReleaseLifecycleFixtureAsync.test.js';

/*** Upper bound for the packed Devtools install; it stays below the consuming test timeout so diagnostics are reported before the test is killed. */
const packedConsumerInstallTimeoutMs = 100_000;

const diagnosticTailLength = 4_000;

/*** Install a packed Devtools artifact and generate the consumer workflow through its public CLI. */
export async function createPackedArtifactConsumerAsync(): Promise<{
  readonly consumer: string;
  readonly directory: string;
  readonly disposeAsync: () => Promise<void>;
}> {
  const directory = await mkdtemp('/tmp/devtools-artifact-packed-consumer-');
  const consumer = join(directory, 'consumer');
  execFileSync('bun', ['run', 'build'], { cwd: process.cwd(), encoding: 'utf8' });
  execFileSync('bun', ['pm', 'pack', '--destination', directory], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  const archiveName = (await readdir(directory)).find((name) => name.endsWith('.tgz'));
  if (archiveName === undefined)
    throw new Error('Expected Bun to create a Devtools package tarball.');
  await mkdir(join(consumer, '.ankh'), { recursive: true });
  await writeFile(join(consumer, '.ankh/release-distribution.json'), artifactReleaseDescriptor());
  await writeFile(
    join(consumer, 'package.json'),
    `${JSON.stringify({ name: 'packed-artifact-consumer', private: true, version: '0.0.0' })}\n`,
  );
  installArchive(consumer, join(directory, archiveName), directory);
  synchronizeWorkflow(consumer);
  return {
    consumer,
    directory,
    disposeAsync: async () => {
      await Promise.all([
        rm(join(consumer, 'node_modules'), { force: true, recursive: true }),
        rm(join(directory, 'bun-cache'), { force: true, recursive: true }),
      ]);
    },
  };
}

/*** Install the exact packed archive in an isolated consumer without lifecycle scripts. */
function installArchive(consumer: string, archive: string, directory: string): void {
  try {
    execFileSync('bun', ['add', '--ignore-scripts', '--no-save', archive], {
      cwd: consumer,
      encoding: 'utf8',
      env: { ...process.env, BUN_INSTALL_CACHE_DIR: join(directory, 'bun-cache') },
      stdio: 'pipe',
      timeout: packedConsumerInstallTimeoutMs,
    });
  } catch (error) {
    throw new Error(describeInstallFailure(error), { cause: error });
  }
}

/*** Preserve the package manager output when the packed consumer install fails or times out. */
function describeInstallFailure(error: unknown): string {
  const failure = error as {
    readonly code?: string;
    readonly stderr?: string;
    readonly stdout?: string;
  };
  const reason =
    failure.code === 'ETIMEDOUT'
      ? `bun add exceeded ${packedConsumerInstallTimeoutMs}ms`
      : 'bun add failed';
  return [
    `${reason} while installing the packed Devtools consumer.`,
    `stdout:\n${tail(failure.stdout ?? '')}`,
    `stderr:\n${tail(failure.stderr ?? '')}`,
  ].join('\n');
}

/*** Keep the end of a diagnostic stream, where the package manager reports the failing step. */
function tail(value: string): string {
  return value.length > diagnosticTailLength ? value.slice(-diagnosticTailLength) : value;
}

/*** Invoke only the installed public CLI to create managed consumer files. */
function synchronizeWorkflow(consumer: string): void {
  execFileSync(
    'node',
    [
      join(consumer, 'node_modules/@ankhorage/devtools/dist/cli/bin/repository.js'),
      'workflows',
      'sync',
      '.',
    ],
    { cwd: consumer, encoding: 'utf8' },
  );
}
