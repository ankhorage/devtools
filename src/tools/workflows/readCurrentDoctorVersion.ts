import { readFileSync } from 'node:fs';

import { isRecord } from '@ankhorage/utility/object';

const DOCTOR_PACKAGE_NAME = '@ankhorage/doctor';

/*** Read the exact Doctor version owned by the current Devtools package release. */
export function readCurrentDoctorVersion(): string {
  return readDoctorVersionFromManifest(
    JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')),
  );
}

/*** Read the exact Doctor version pinned by a Devtools package manifest. */
export function readDoctorVersionFromManifest(manifest: unknown): string {
  if (!isRecord(manifest) || !isRecord(manifest.devDependencies)) {
    throw new Error('Devtools package.json must define development dependencies.');
  }

  const version = new Map(Object.entries(manifest.devDependencies)).get(DOCTOR_PACKAGE_NAME);
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error(`Devtools must pin ${DOCTOR_PACKAGE_NAME} to one exact version.`);
  }
  return version;
}
