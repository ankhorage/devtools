import { parse } from 'yaml';

import { isRecord } from '@ankhorage/utility/object';

import type { ExternalSuiteInvocation } from '../../types/external-acceptance.js';

/*** Find the push workflow steps whose success proves that a declared script passed. */
export function resolveExternalSuiteInvocations(
  path: string,
  source: string,
  scripts: readonly string[],
): readonly ExternalSuiteInvocation[] {
  const workflow: unknown = parse(source);
  if (!isRecord(workflow) || !runsOnPush(workflow.on) || !isRecord(workflow.jobs)) return [];
  const workflowRunDefaults = readRunDefaults(workflow);
  return Object.entries(workflow.jobs).flatMap(([key, job]) => {
    if (!isRecord(job) || !checksOutTriggeringCommit(job) || isTolerated(job)) return [];
    const defaults = { ...workflowRunDefaults, ...readRunDefaults(job) };
    return readSteps(job).flatMap((step) => {
      const { run } = step;
      if (typeof run !== 'string' || isTolerated(step) || !isFailFast({ ...defaults, ...step })) {
        return [];
      }
      const name = typeof step.name === 'string' ? step.name : 'Run ' + run.split('\n')[0];
      return scripts
        .filter((script) => propagatesScriptFailure(run, script))
        .map((script) => ({
          jobPattern: toDisplayNamePattern(typeof job.name === 'string' ? job.name : key),
          script,
          stepPattern: toDisplayNamePattern(name.trim(), ''),
          workflow: path,
        }));
    });
  });
}

/*** Accept only a plain top-level command line, so that a failing script always fails its step. */
function propagatesScriptFailure(run: string, script: string): boolean {
  const lines = run.split('\n');
  const command = new RegExp(
    '^(?:[A-Za-z_]\\w*=(?:"[^"]*"|\'[^\']*\'|[^\\s"\']*)\\s+)*bun run ' +
      escapePattern(script) +
      '(?:\\s+(?:\\$\\{\\{[^}]*\\}\\}|[^\\s|&;$`()<>])+)*\\s*$',
    'u',
  );
  return lines.some((line, index) => {
    if (!command.test(line)) return false;
    const preceding = lines.slice(0, index);
    const continued = /(?:\\|&&|\|\||\|)\s*$/u.test(preceding.at(-1) ?? '');
    const disabled = preceding.some((other) => /^\s*(?:set\s+\+|exit\b)/u.test(other));
    const openBlocks = preceding.reduce(
      (depth, other) =>
        depth +
        countMatches(other, /(?:^|;)\s*(?:if|for|while|until|case)\b|\{\s*$/gu) -
        countMatches(other, /(?:^|;)\s*(?:fi|done|esac)\b|^\s*\}/gu),
      0,
    );
    return !continued && !disabled && openBlocks === 0;
  });
}

/*** Count shell block keywords on one line. */
function countMatches(line: string, pattern: RegExp): number {
  return line.match(pattern)?.length ?? 0;
}

/*** Turn a YAML display name into the names GitHub reports, including matrix expansions. */
function toDisplayNamePattern(name: string, suffix = '(?: \\(.*\\))?'): RegExp {
  const literal = name
    .split(/\$\{\{.*?\}\}/u)
    .map(escapePattern)
    .join('.*');
  return new RegExp('^' + literal + suffix + '$', 'u');
}

/*** Escape a literal for use inside a regular expression. */
function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/*** Recognize the three YAML spellings of a push trigger. */
function runsOnPush(trigger: unknown): boolean {
  if (typeof trigger === 'string') return trigger === 'push';
  if (Array.isArray(trigger)) return trigger.includes('push');
  return isRecord(trigger) && 'push' in trigger;
}

/*** Require a checkout of the triggering commit, which is the revision the run is filed under. */
function checksOutTriggeringCommit(job: Record<string, unknown>): boolean {
  const checkouts = readSteps(job).filter(
    (step) => typeof step.uses === 'string' && step.uses.startsWith('actions/checkout@'),
  );
  return (
    checkouts.length > 0 &&
    checkouts.every(
      (step) =>
        !isRecord(step.with) || (step.with.ref === undefined && step.with.repository === undefined),
    )
  );
}

/*** Read the well-formed steps of one job. */
function readSteps(job: Record<string, unknown>): readonly Record<string, unknown>[] {
  return Array.isArray(job.steps) ? job.steps.filter(isRecord) : [];
}

/*** Read inherited `defaults.run` settings. */
function readRunDefaults(owner: Record<string, unknown>): Record<string, unknown> {
  const { defaults } = owner;
  return isRecord(defaults) && isRecord(defaults.run) ? defaults.run : {};
}

/*** A tolerated failure is reported as success and therefore proves nothing. */
function isTolerated(owner: Record<string, unknown>): boolean {
  const tolerated = owner['continue-on-error'];
  return tolerated !== undefined && tolerated !== false;
}

/*** Require the default bash error handling in the repository root. */
function isFailFast(settings: Record<string, unknown>): boolean {
  return (
    (settings.shell === undefined || settings.shell === 'bash') &&
    settings['working-directory'] === undefined
  );
}
