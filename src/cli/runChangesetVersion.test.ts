import { expect, test } from 'bun:test';

import { runChangesetAsync } from './runChangesetAsync.js';

test('synchronizes Devtools skills after a successful version operation', async () => {
  const versions: string[] = [];
  const dependencies = {
    readCurrentPackageManifestAsync: () =>
      Promise.resolve(JSON.stringify({ name: '@ankhorage/devtools', version: '1.2.3' })),
    readGitFileAsync: () => Promise.resolve(''),
    runExternalToolAsync: () => Promise.resolve({ exitCode: 0 }),
    synchronizeSkillsAsync: (version: string) => {
      versions.push(version);
      return Promise.resolve();
    },
  };

  await runChangesetAsync(['version'], dependencies);
  expect(versions).toEqual(['1.2.3']);
  await runChangesetAsync(['status'], dependencies);
  await runChangesetAsync(['version'], {
    ...dependencies,
    runExternalToolAsync: () => Promise.resolve({ exitCode: 1 }),
  });
  await runChangesetAsync(['version'], {
    ...dependencies,
    readCurrentPackageManifestAsync: () =>
      Promise.resolve(JSON.stringify({ name: 'consumer', version: '1.2.3' })),
  });
  expect(versions).toEqual(['1.2.3']);
});
