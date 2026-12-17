import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { artifactReleaseDescriptor } from './createArtifactReleaseLifecycleFixtureAsync.test.js';

/*** Upper bound for the packed Devtools dependency tree install; it stays below the consuming test timeout so npm diagnostics are reported before the test is killed. */
const packedConsumerInstallTimeoutMs = 200_000;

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
        rm(join(directory, 'npm-cache'), { force: true, recursive: true }),
      ]);
    },
  };
}

/*** Install the exact packed archive in an isolated consumer without lifecycle scripts. */
function installArchive(consumer: string, archive: string, directory: string): void {
  const cache = join(directory, 'npm-cache');
  try {
    execFileSync('npm', ['install', '--ignore-scripts', '--no-save', archive], {
      cwd: consumer,
      encoding: 'utf8',
      env: { ...process.env, npm_config_cache: cache },
      stdio: 'pipe',
      timeout: packedConsumerInstallTimeoutMs,
    });
  } catch (error) {
    throw new Error(describeInstallFailure(error, cache), { cause: error });
  }
}

/*** Preserve npm output and the latest npm debug log when the packed consumer install fails or times out. */
function describeInstallFailure(error: unknown, cache: string): string {
  const failure = error as {
    readonly code?: string;
    readonly stderr?: string;
    readonly stdout?: string;
  };
  const reason =
    failure.code === 'ETIMEDOUT'
      ? `npm install exceeded ${packedConsumerInstallTimeoutMs}ms`
      : 'npm install failed';
  return [
    `${reason} while installing the packed Devtools consumer.`,
    `stdout:\n${tail(failure.stdout ?? '')}`,
    `stderr:\n${tail(failure.stderr ?? '')}`,
    `npm debug log:\n${tail(readLatestNpmLog(cache))}`,
  ].join('\n');
}

/*** Read the most recent npm debug log from the isolated npm cache, if npm wrote one. */
function readLatestNpmLog(cache: string): string {
  try {
    const logs = join(cache, '_logs');
    const latest = readdirSync(logs).sort().at(-1);
    return latest === undefined ? '' : readFileSync(join(logs, latest), 'utf8');
  } catch {
    return '';
  }
}

/*** Keep the end of a diagnostic stream, where npm reports the failing step. */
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
