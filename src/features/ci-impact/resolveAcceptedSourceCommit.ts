import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { isRecord } from '@ankhorage/utility/object';

/*** Name the tested commit behind a release candidate that only adds release metadata to it. */
export function resolveAcceptedSourceCommit(cwd: string): string {
  const git = (...args: readonly string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const [head, subject, parents] = git('show', '-s', '--format=%H%n%s%n%P', 'HEAD').split('\n');
  // Release commits skip CI, so their evidence is the commit they were versioned from.
  const isReleaseCommit =
    subject === 'chore(release): version packages [skip ci]' && /^[a-f0-9]{40}$/u.test(parents);
  const source = isReleaseCommit ? parents : head;
  const changed = git('diff', '--name-only', '--no-renames', '-z', source, '--');
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z');
  const onlyVersioned = () =>
    isDeepStrictEqual(
      readUnversionedManifest(git('show', source + ':package.json')),
      readUnversionedManifest(readFileSync(join(cwd, 'package.json'), 'utf8')),
    );
  const unverified = (changed + untracked)
    .split('\0')
    .filter(Boolean)
    .filter((path) => !isReleaseMetadata(path) && !(path === 'package.json' && onlyVersioned()));
  if (unverified.length > 0) {
    throw new Error(
      'The release candidate differs from the accepted source ' +
        source +
        ' beyond release metadata: ' +
        unverified.join(', ') +
        '. External acceptance never ran against these changes.',
    );
  }
  return source;
}

/*** Recognize the files that versioning and documentation generation own. */
function isReleaseMetadata(path: string): boolean {
  return (
    /^\.changeset\/[^/]+\.md$/u.test(path) ||
    path.startsWith('paradox/') ||
    /(?:^|\/)(?:CHANGELOG|README)\.md$/u.test(path)
  );
}

/*** Drop the release version, the only manifest field versioning may change. */
function readUnversionedManifest(source: string): unknown {
  const manifest: unknown = JSON.parse(source);
  if (!isRecord(manifest)) return manifest;
  return Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'version'));
}
