import { readFile, realpath, writeFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { format } from 'prettier';

import { resolvePathWithinRoot } from '@ankhorage/utility/node/path';

import type { ApmReleaseDescriptorPort } from '../../../../types/apm-release-validation.js';

import { readApmReleaseManifestAsync } from './readApmReleaseManifestAsync.js';

/*** Supply bounded owner-document reads and idempotent writes for release synchronization. */
export function createApmReleaseDescriptorPort(targetDirectory: string): ApmReleaseDescriptorPort {
  return {
    readDescriptorAsync: async (subpath) =>
      readApmReleaseManifestAsync(await descriptorPathAsync(targetDirectory, subpath)),
    readPackageAsync: () => readApmReleaseManifestAsync(resolve(targetDirectory, 'package.json')),
    writeDescriptorAsync: async (subpath, descriptor) => {
      const path = await descriptorPathAsync(targetDirectory, subpath);
      const before = await readFile(path, 'utf8');
      const after = await format(JSON.stringify(descriptor), {
        parser: 'json',
        printWidth: 100,
        tabWidth: 2,
      });
      if (before === after) return false;
      await writeFile(path, after, 'utf8');
      return true;
    },
  };
}

/*** Prevent descriptor reads and writes from following paths or symlinks outside the owner root. */
async function descriptorPathAsync(target: string, subpath: string): Promise<string> {
  const root = await realpath(target);
  const resolved = await realpath(resolvePathWithinRoot(root, subpath));
  return resolvePathWithinRoot(root, relative(root, resolved));
}
