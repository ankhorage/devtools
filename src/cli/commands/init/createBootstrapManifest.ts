import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { REPOSITORY_RULE_METADATA } from '@ankhorage/rules-repository';

import { renderBootstrapLicense } from '../../../features/repository-bootstrap/renderBootstrapLicense.js';

/*** Construct the authored package manifest for a selected fresh-project starter. */
export function createBootstrapManifest(
  values: Record<string, string | boolean | undefined>,
  projectType: 'application' | 'package',
  releaseProfile: 'none' | 'npm',
): Record<string, unknown> {
  const repository = requiredBootstrapString(values.repository, '--repository');
  const publishesToNpm = releaseProfile === 'npm' && projectType === 'package';
  return {
    bugs: { url: `https://github.com/${repository}/issues` },
    description: requiredBootstrapString(values.description, '--description'),
    ...(projectType === 'package'
      ? {
          engines: { node: REPOSITORY_RULE_METADATA.runtime.node.engineRange },
          exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
          files: ['dist'],
        }
      : {}),
    homepage: values.homepage ?? `https://github.com/${repository}#readme`,
    keywords: requiredBootstrapString(values.keywords, '--keywords')
      .split(',')
      .map((keyword) => keyword.trim())
      .filter((keyword) => keyword !== ''),
    license: requiredBootstrapString(values.license, '--license'),
    name: requiredBootstrapString(values.name, '--name'),
    private: !publishesToNpm,
    ...(publishesToNpm ? { publishConfig: { access: 'public' } } : {}),
    repository: { type: 'git', url: `git+https://github.com/${repository}.git` },
    ...(projectType === 'package' && values.kind === 'library' ? { sideEffects: false } : {}),
    version: values.version ?? '0.1.0',
  };
}

/*** Read an explicit license or render a supported SPDX template for a fresh project. */
export async function readBootstrapLicenseInputsAsync(
  target: string,
  license: string | undefined,
  licenseFile: string | undefined,
  copyrightOwner: string | undefined,
): Promise<string | undefined> {
  if (await Bun.file(resolve(target, 'LICENSE')).exists()) return undefined;
  if (copyrightOwner?.trim() === undefined || copyrightOwner.trim() === '')
    throw new Error('Supply --copyright-owner to create LICENSE.');
  if (licenseFile !== undefined)
    return await readExplicitBootstrapLicenseAsync(target, licenseFile, copyrightOwner);
  const template = renderBootstrapLicense(license, copyrightOwner);
  if (template === undefined)
    throw new Error('Supply --license-file for a license without a built-in SPDX template.');
  return template;
}

/*** Read an explicit license only when it identifies the supplied copyright owner. */
async function readExplicitBootstrapLicenseAsync(
  target: string,
  licenseFile: string,
  copyrightOwner: string,
): Promise<string> {
  const contents = await readFile(resolve(target, licenseFile), 'utf8');
  if (!contents.includes(copyrightOwner))
    throw new Error('The license text must include the explicit copyright owner.');
  return contents;
}

/*** Require a non-empty explicit CLI value for fresh project identity. */
export function requiredBootstrapString(
  value: string | boolean | undefined,
  option: string,
): string {
  if (typeof value !== 'string' || value.trim() === '')
    throw new Error(`Supply ${option} for a new package.`);
  return value;
}
