import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { renderWorkflowAsync, type WorkflowPolicy } from './renderWorkflowAsync.js';

/*** Renders the canonical workflow while retaining Renovate's exact trusted release. */
export async function renderRenovateWorkflowAsync(
  sourceUrl: URL,
  targetDirectory: string,
  policy: WorkflowPolicy,
): Promise<string> {
  const template = await renderWorkflowAsync(sourceUrl, policy);
  readSingleRenovateWorkflowRelease(template, 'Devtools workflow template');
  const target = await readOptionalWorkflowAsync(
    resolve(targetDirectory, RENOVATE_WORKFLOW_RELATIVE_PATH),
  );
  if (target === null) return template;

  const release = readSingleRenovateWorkflowRelease(target, 'target workflow', false);
  if (release === undefined) {
    if (readLegacyRenovateWorkflowDigests(target) !== 1) {
      throw new Error(
        'Expected exactly one immutable Renovate workflow release in the target workflow.',
      );
    }
    return template;
  }
  return template.replace(
    RENOVATE_WORKFLOW_REFERENCE_PATTERN,
    (_reference, prefix: string, _templateDigest: string, _marker: string, suffix: string) =>
      `${prefix}${release.digest}${release.marker}${suffix}`,
  );
}

/*** Reads one exact immutable Renovate release from the canonical workflow reference. */
function readSingleRenovateWorkflowRelease(
  contents: string,
  source: string,
  required = true,
): RenovateWorkflowRelease | undefined {
  const matches = [...contents.matchAll(RENOVATE_WORKFLOW_REFERENCE_PATTERN)];
  const match = matches.length === 1 ? matches[0] : undefined;
  if (match === undefined) {
    if (!required && matches.length === 0) return undefined;
    throw new Error(`Expected exactly one immutable Renovate workflow release in the ${source}.`);
  }
  const [, _prefix, digest, marker] = match;
  return { digest, marker };
}

/*** Counts legacy immutable pins so synchronization can migrate them to the canonical release. */
function readLegacyRenovateWorkflowDigests(contents: string): number {
  return [...contents.matchAll(LEGACY_RENOVATE_WORKFLOW_REFERENCE_PATTERN)].length;
}

/*** Reads an existing managed workflow without treating first-time creation as an error. */
async function readOptionalWorkflowAsync(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return null;
    throw error;
  }
}

/*** Narrows filesystem failures to Node errors with stable codes. */
function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

const RENOVATE_WORKFLOW_REFERENCE_PATTERN =
  /^([ \t]*uses:[ \t]+ankhorage\/renovate\/\.github\/workflows\/changeset\.yml@)([0-9a-f]{40})([ \t]+# renovate: workflow=\d+\.\d+\.\d+)([ \t]*)$/gmu;
const LEGACY_RENOVATE_WORKFLOW_REFERENCE_PATTERN =
  /^[ \t]*uses:[ \t]+ankhorage\/renovate\/\.github\/workflows\/changeset\.yml@[0-9a-f]{40}[ \t]*$/gmu;
const RENOVATE_WORKFLOW_RELATIVE_PATH = '.github/workflows/renovate.yml';

interface RenovateWorkflowRelease {
  readonly digest: string;
  readonly marker: string;
}
