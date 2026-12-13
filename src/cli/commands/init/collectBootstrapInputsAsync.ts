import { basename } from 'node:path';

import prompts from 'prompts';

import { planStarterInfrastructure } from '@ankhorage/infra';

import { repositoryMetadataKinds } from '../../../constants/repositoryMetadataKinds.js';
import { planApplicationInfrastructure } from '../../../features/repository-bootstrap/materializeApplicationStarterAsync.js';

import {
  askAsync,
  askMissingTextAsync,
  type BootstrapValues,
  cancelBootstrap,
  type Choice,
  selectMissingOptionAsync,
  selectOptionAsync,
} from './bootstrapPrompts.js';
import { resolveBootstrapProjectType } from './resolveApplicationBootstrap.js';
import { validateBootstrapPackageName } from './validateBootstrapPackageName.js';

const projectTypes: readonly Choice<string>[] = [
  { title: 'Application', value: 'application' },
  { title: 'Standalone TypeScript Package', value: 'package' },
];
const releaseProfiles: readonly Choice<string>[] = [
  { title: 'npm public package', value: 'npm' },
  { title: 'No npm release', value: 'none' },
];
const githubVisibilities: readonly Choice<string>[] = [
  { title: 'Private', value: 'private' },
  { title: 'Public', value: 'public' },
];
const repositoryModes: readonly Choice<string>[] = [
  { title: 'Local-only initialization', value: 'local' },
  { title: 'Adopt or create GitHub repository', value: 'adopt' },
  { title: 'Create GitHub repository and publish the initial commit', value: 'publish' },
];
const licenses: readonly Choice<string>[] = [
  { title: 'MIT', value: 'MIT' },
  { title: 'Apache-2.0', value: 'Apache-2.0' },
  { title: 'ISC', value: 'ISC' },
];

/*** Prompt for a complete bootstrap plan only when standard input is an interactive terminal. */
export async function collectBootstrapInputsAsync(
  values: BootstrapValues,
  target: string,
  interactive: boolean = process.stdin.isTTY,
): Promise<BootstrapValues> {
  if (!interactive || isCompleteBootstrapInvocation(values)) return values;
  const identified = await collectProjectIdentityAsync(values, target);
  const projectTyped = await collectProjectTypeAsync(identified);
  const typed = await collectRepositoryKindAsync(projectTyped);
  const started = await collectApplicationStarterAsync(typed);
  const described = await collectProjectMetadataAsync(started);
  const planned = await collectReleasePlanAsync(described);
  await confirmBootstrapPlanAsync(planned);
  return planned;
}

/*** Gather a package name and GitHub identity with safe defaults from the target directory. */
async function collectProjectIdentityAsync(
  values: BootstrapValues,
  target: string,
): Promise<BootstrapValues> {
  const directory = basename(target);
  const repositoryArg = typeof values.repository === 'string' ? values.repository : undefined;
  const suggestedName =
    repositoryArg !== undefined ? `@${repositoryArg}` : `@ankhorage/${directory}`;
  const named = await askMissingTextAsync(values, 'name', 'Package name', suggestedName, {
    validate: (answer) => validateBootstrapPackageName(answer) ?? true,
  });
  const name = requiredValue(named, 'name');
  const repositoryName = repositoryNameFromPackageName(name);
  const titled = await askMissingTextAsync(
    named,
    'title',
    'Project title',
    titleFromRepositoryName(scopeFromPackageName(name) ?? 'ankhorage', repositoryName),
  );
  const owner = await askMissingTextAsync(
    titled,
    'github-owner',
    'GitHub owner',
    scopeFromPackageName(name) ?? 'ankhorage',
  );
  const repository = await askMissingTextAsync(
    owner,
    'repository',
    'GitHub repository',
    `${requiredValue(owner, 'github-owner')}/${repositoryName}`,
    { validate: (answer) => /^[^/\s]+\/[^/\s]+$/u.test(answer) || 'Use owner/name.' },
  );
  return await askMissingTextAsync(repository, 'description', 'Description', '', {
    validate: (answer) => answer.trim() !== '' || 'Enter a short description.',
  });
}

/*** Select the technical project type, which alone decides the initialization path. */
async function collectProjectTypeAsync(values: BootstrapValues): Promise<BootstrapValues> {
  return await selectMissingOptionAsync(
    values,
    'project-type',
    'Project type',
    projectTypes,
    'application',
  );
}

/*** Select the canonical repository kind, defaulting from but never decided by the project type. */
async function collectRepositoryKindAsync(values: BootstrapValues): Promise<BootstrapValues> {
  return await selectMissingOptionAsync(
    values,
    'kind',
    'Repository kind',
    repositoryMetadataKinds.map((kind) => ({ title: kind, value: kind })),
    values['project-type'] === 'package' ? 'library' : 'application',
  );
}

/*** Gather only released application choices, leaving all provider values explicit. */
async function collectApplicationStarterAsync(values: BootstrapValues): Promise<BootstrapValues> {
  if (resolveBootstrapProjectType(values) !== 'application') return values;
  const target = await selectMissingOptionAsync(
    values,
    'application-target',
    'Application target',
    [{ title: 'Universal Expo', value: 'universal-expo' }],
    'universal-expo',
  );
  const framework = await selectMissingOptionAsync(
    target,
    'ui-framework',
    'UI framework',
    [
      { title: 'ZORA', value: 'zora' },
      { title: 'None', value: 'none' },
    ],
    'zora',
  );
  if (typeof framework['infrastructure-config'] === 'string') return framework;
  const selection = await selectInfrastructureProviderAsync();
  if (selection === undefined) return framework;
  const configuration = await askAsync(
    {
      message: `Configuration JSON for ${selection.id}`,
      type: 'text',
      validate: (answer: string) =>
        answer.trim() !== '' || 'Infrastructure configuration is required.',
    },
    '',
  );
  const infrastructure = planApplicationInfrastructure(configuration.trim());
  if (!infrastructure.packageDependencies.includes(selection.packageName))
    throw new Error(`Configuration does not select ${selection.id} for ${selection.capability}.`);
  return { ...framework, 'infrastructure-config': configuration.trim() };
}

/*** Select an explicit infrastructure capability and provider from the released planner catalog. */
async function selectInfrastructureProviderAsync(): Promise<
  undefined | { readonly capability: string; readonly id: string; readonly packageName: string }
> {
  const plan = planStarterInfrastructure();
  const capability = await selectOptionAsync(
    'Infrastructure capability',
    [
      { title: 'None', value: 'none' },
      ...plan.providerGroups.map(({ capability: value }) => ({ title: value, value })),
    ],
    'none',
  );
  if (capability === 'none') return undefined;
  const group = plan.providerGroups.find((entry) => entry.capability === capability);
  if (group === undefined)
    throw new Error('The selected infrastructure capability is unavailable.');
  const provider = await selectOptionAsync(
    `${capability} provider`,
    group.providers.map(({ id, packageName }) => ({
      title: `${id} (${packageName})`,
      value: id,
    })),
    group.providers[0].id,
  );
  const choice = group.providers.find(({ id }) => id === provider);
  if (choice === undefined) throw new Error('The selected infrastructure provider is unavailable.');
  return { capability, id: choice.id, packageName: choice.packageName };
}

/*** Gather the remaining authored metadata still absent from CLI arguments. */
async function collectProjectMetadataAsync(values: BootstrapValues): Promise<BootstrapValues> {
  const keywords = await askMissingTextAsync(
    values,
    'keywords',
    'Keywords (comma-separated)',
    `${repositoryNameFromPackageName(requiredValue(values, 'name'))}, typescript`,
  );
  const licensed = await selectMissingOptionAsync(keywords, 'license', 'License', licenses, 'MIT');
  return await askMissingTextAsync(
    licensed,
    'copyright-owner',
    'Copyright owner',
    requiredValue(licensed, 'github-owner'),
  );
}

/*** Gather independent npm, GitHub visibility, and repository lifecycle choices. */
async function collectReleasePlanAsync(values: BootstrapValues): Promise<BootstrapValues> {
  const released = await selectMissingOptionAsync(
    values,
    'release-profile',
    'npm release profile',
    releaseProfiles,
    'npm',
  );
  const visible = await selectMissingOptionAsync(
    released,
    'github-visibility',
    'GitHub visibility',
    githubVisibilities,
    'private',
  );
  if (visible['reconcile-github'] === true || visible['publish-initial-git'] === true)
    return visible;
  const mode = await selectOptionAsync('Repository initialization', repositoryModes, 'local');
  return {
    ...visible,
    'publish-initial-git': mode === 'publish',
    'reconcile-github': mode === 'adopt' || mode === 'publish',
  };
}

/*** Avoid prompting when an invocation already declares every fresh-package input. */
function isCompleteBootstrapInvocation(values: BootstrapValues): boolean {
  return [
    'name',
    'repository',
    'description',
    'keywords',
    'license',
    'copyright-owner',
    'release-profile',
    'kind',
    'title',
  ].every((field) => typeof new Map(Object.entries(values)).get(field) === 'string');
}

/*** Derive the unscoped repository default from a scoped or unscoped npm package name. */
function repositoryNameFromPackageName(name: string): string {
  return name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
}

/*** Read the npm scope of a package name without its leading at-sign. */
function scopeFromPackageName(name: string): string | undefined {
  return name.startsWith('@') ? name.slice(1, name.indexOf('/')) : undefined;
}

/*** Suggest a human-readable title such as `Ankhorage Notification`. */
function titleFromRepositoryName(owner: string, repositoryName: string): string {
  return [owner, ...repositoryName.split(/[-_.\s]+/u)]
    .filter((word) => word !== '')
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}

/*** Render the complete plan and reject every response except an explicit affirmative. */
async function confirmBootstrapPlanAsync(values: BootstrapValues): Promise<void> {
  process.stdout.write(
    `\nPlan\n  package: ${values.name}\n  repository: ${values.repository}\n  project type: ${resolveBootstrapProjectType(values)}\n  repository kind: ${values.kind}\n  application target: ${values['application-target'] ?? 'n/a'}\n  UI framework: ${values['ui-framework'] ?? 'n/a'}\n  infrastructure: ${values['infrastructure-config'] === undefined ? 'none' : 'configured'}\n  license: ${values.license}\n  npm: ${values['release-profile']}\n  GitHub: ${values['github-visibility']}\n  initialize: ${values['publish-initial-git'] === true ? 'publish' : values['reconcile-github'] === true ? 'adopt/create' : 'local only'}\n\n`,
  );
  const confirmed = await prompts(
    { initial: false, message: 'Create this project?', name: 'value', type: 'confirm' },
    { onCancel: cancelBootstrap },
  );
  if (confirmed.value !== true) throw new Error('Bootstrap cancelled.');
}

/*** Read a previously collected string without accepting missing interactive identity. */
function requiredValue(values: BootstrapValues, field: string): string {
  const value = new Map(Object.entries(values)).get(field);
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`Supply ${field}.`);
  return value;
}
