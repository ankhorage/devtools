import { basename } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { planStarterInfrastructure } from '@ankhorage/infra';

type BootstrapValue = string | boolean | undefined;
type BootstrapValues = Record<string, BootstrapValue>;
type Terminal = ReturnType<typeof createInterface>;

const projectTypes = [
  { label: 'Application', value: 'application' },
  { label: 'Standalone TypeScript package', value: 'package' },
] as const;
const releaseProfiles = [
  { label: 'npm public package', value: 'npm' },
  { label: 'No npm release', value: 'none' },
] as const;
const githubVisibilities = [
  { label: 'Private', value: 'private' },
  { label: 'Public', value: 'public' },
] as const;
const repositoryModes = [
  { label: 'Local-only initialization', value: 'local' },
  { label: 'Adopt or create GitHub repository', value: 'adopt' },
  { label: 'Create GitHub repository and publish the initial commit', value: 'publish' },
] as const;

/*** Prompt for a complete bootstrap plan only when standard input is an interactive terminal. */
export async function collectBootstrapInputsAsync(
  values: BootstrapValues,
  target: string,
): Promise<BootstrapValues> {
  if (!process.stdin.isTTY) return values;
  if (isCompleteBootstrapInvocation(values)) return values;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const identified = await collectProjectIdentityAsync(terminal, values, target);
    const started = await collectApplicationStarterAsync(terminal, identified);
    const described = await collectProjectMetadataAsync(terminal, started);
    const planned = await collectReleasePlanAsync(terminal, described);
    await confirmBootstrapPlanAsync(terminal, planned);
    return planned;
  } finally {
    terminal.close();
  }
}

/*** Gather only released application choices, leaving all provider values explicit. */
async function collectApplicationStarterAsync(
  terminal: Terminal,
  values: BootstrapValues,
): Promise<BootstrapValues> {
  if (values['project-type'] !== 'application') return values;
  const target = await selectMissingOptionAsync(
    terminal,
    values,
    'application-target',
    'Application target',
    [{ label: 'Universal Expo', value: 'universal-expo' }],
  );
  const framework = await selectMissingOptionAsync(
    terminal,
    target,
    'ui-framework',
    'UI framework',
    [
      { label: 'ZORA', value: 'zora' },
      { label: 'None', value: 'none' },
    ],
  );
  if (typeof framework['infrastructure-config'] === 'string') return framework;
  terminal.write(`\nInfrastructure (default: none)\n${renderInfrastructureCatalog()}\n`);
  const configuration = await askTerminalQuestionAsync(
    terminal,
    'Infrastructure configuration JSON (leave empty for none): ',
  );
  return configuration.trim() === ''
    ? framework
    : { ...framework, 'infrastructure-config': configuration.trim() };
}

/*** Render only provider identities exposed by the released Infra planner for explicit selection. */
function renderInfrastructureCatalog(): string {
  const providers = planStarterInfrastructure().providerGroups.flatMap(
    ({ providers }) => providers,
  );
  const unique = [...new Map(providers.map((provider) => [provider.id, provider])).values()];
  return unique
    .map(({ id, kind, packageName }) => `  - ${id} (${kind}, ${packageName})`)
    .join('\n');
}

/*** Gather a package name and GitHub identity with safe defaults from the target directory. */
async function collectProjectIdentityAsync(
  terminal: Terminal,
  values: BootstrapValues,
  target: string,
): Promise<BootstrapValues> {
  const named = await askMissingTextAsync(
    terminal,
    values,
    'name',
    'Project name',
    basename(target),
  );
  const owner = await askMissingTextAsync(
    terminal,
    named,
    'github-owner',
    'GitHub owner',
    'ankhorage',
  );
  const repository = await askMissingTextAsync(
    terminal,
    owner,
    'repository',
    'GitHub repository',
    `${requiredValue(owner, 'github-owner')}/${repositoryNameFromPackageName(requiredValue(named, 'name'))}`,
  );
  return await selectMissingOptionAsync(
    terminal,
    repository,
    'project-type',
    'Project type',
    projectTypes,
  );
}

/*** Gather only the authored package and repository metadata still absent from CLI arguments. */
async function collectProjectMetadataAsync(
  terminal: Terminal,
  values: BootstrapValues,
): Promise<BootstrapValues> {
  const described = await askMissingFieldsAsync(terminal, values, [
    ['title', 'Project title', requiredValue(values, 'name')],
    ['description', 'Package description', ''],
    ['summary', 'Repository summary', ''],
    ['purpose', 'Repository purpose', ''],
    ['kind', 'Repository kind', 'tooling'],
    ['keywords', 'Keywords (comma-separated)', ''],
  ]);
  const licensed = await selectMissingOptionAsync(terminal, described, 'license', 'License', [
    { label: 'MIT', value: 'MIT' },
    { label: 'Apache-2.0', value: 'Apache-2.0' },
    { label: 'ISC', value: 'ISC' },
  ]);
  return await askMissingTextAsync(
    terminal,
    licensed,
    'copyright-owner',
    'Copyright owner',
    requiredValue(licensed, 'github-owner'),
  );
}

/*** Gather independent npm, GitHub visibility, and repository lifecycle choices. */
async function collectReleasePlanAsync(
  terminal: Terminal,
  values: BootstrapValues,
): Promise<BootstrapValues> {
  const released = await selectMissingOptionAsync(
    terminal,
    values,
    'release-profile',
    'npm release profile',
    releaseProfiles,
  );
  const visible = await selectMissingOptionAsync(
    terminal,
    released,
    'github-visibility',
    'GitHub visibility',
    githubVisibilities,
  );
  if (visible['reconcile-github'] === true || visible['publish-initial-git'] === true)
    return visible;
  const mode = await selectTerminalOptionAsync(
    terminal,
    'Repository initialization',
    repositoryModes,
  );
  return {
    ...visible,
    'reconcile-github': mode === 'adopt' || mode === 'publish',
    'publish-initial-git': mode === 'publish',
  };
}

/*** Ask for one missing text field while preserving a caller-provided CLI argument. */
async function askMissingTextAsync(
  terminal: Terminal,
  values: BootstrapValues,
  field: string,
  label: string,
  defaultValue: string,
): Promise<BootstrapValues> {
  if (typeof values[field] === 'string') return values;
  const answer = await askTerminalQuestionAsync(terminal, `${label} (${defaultValue}): `);
  return { ...values, [field]: answer.trim() === '' ? defaultValue : answer.trim() };
}

/*** Collect a cohesive group of text fields without repeating explicit arguments. */
async function askMissingFieldsAsync(
  terminal: Terminal,
  values: BootstrapValues,
  fields: readonly (readonly [string, string, string])[],
): Promise<BootstrapValues> {
  return await fields.reduce(
    async (pending, [field, label, defaultValue]) =>
      await askMissingTextAsync(terminal, await pending, field, label, defaultValue),
    Promise.resolve(values),
  );
}

/*** Select an option using arrow keys and Enter in the native terminal. */
async function selectTerminalOptionAsync<T extends string>(
  terminal: Terminal,
  label: string,
  options: readonly { readonly label: string; readonly value: T }[],
): Promise<T> {
  process.stdout.write(`\n${label}\n`);
  let selected = 0;
  let hasRendered = false;
  const render = () => {
    renderOptions(options, selected, hasRendered);
    hasRendered = true;
  };
  render();
  process.stdin.setRawMode(true);
  try {
    return await waitForTerminalSelectionAsync(
      options,
      () => selected,
      (next) => {
        selected = next;
        render();
      },
    );
  } finally {
    process.stdin.setRawMode(false);
    terminal.write('\n');
  }
}

/*** Render a menu in place after the initial selection display. */
function renderOptions<T extends string>(
  options: readonly { readonly label: string; readonly value: T }[],
  selected: number,
  redraw: boolean,
): void {
  if (redraw) process.stdout.write(`\x1b[${options.length}A`);
  process.stdout.write(
    options.map((option, index) => `${index === selected ? '❯' : ' '} ${option.label}\n`).join(''),
  );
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
    'summary',
    'purpose',
  ].every((field) => typeof values[field] === 'string');
}

/*** Derive a plain repository default from a scoped or unscoped npm package name. */
function repositoryNameFromPackageName(name: string): string {
  return name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
}

/*** Resolve a single arrow-key menu choice without retaining input listeners. */
async function waitForTerminalSelectionAsync<T extends string>(
  options: readonly { readonly label: string; readonly value: T }[],
  selected: () => number,
  setSelected: (next: number) => void,
): Promise<T> {
  return await new Promise<T>((resolveSelection, rejectSelection) => {
    const onKey = (key: Buffer) => {
      const value = key.toString();
      if (value === '\u0003') finish(() => rejectSelection(new Error('Bootstrap cancelled.')));
      if (value === '\r') finish(() => resolveSelection(options[selected()].value));
      if (value === '\u001b[A') setSelected((selected() + options.length - 1) % options.length);
      if (value === '\u001b[B') setSelected((selected() + 1) % options.length);
    };
    const finish = (result: () => void) => {
      process.stdin.off('data', onKey);
      result();
    };
    process.stdin.on('data', onKey);
  });
}

/*** Select an option only when the corresponding explicit CLI argument is absent. */
async function selectMissingOptionAsync<T extends string>(
  terminal: Terminal,
  values: BootstrapValues,
  field: string,
  label: string,
  options: readonly { readonly label: string; readonly value: T }[],
): Promise<BootstrapValues> {
  if (typeof values[field] === 'string') return values;
  return { ...values, [field]: await selectTerminalOptionAsync(terminal, label, options) };
}

/*** Render the complete plan and reject every response except an explicit affirmative. */
async function confirmBootstrapPlanAsync(
  terminal: Terminal,
  values: BootstrapValues,
): Promise<void> {
  terminal.write(
    `\nPlan\n  package: ${values.name}\n  repository: ${values.repository}\n  type: ${values['project-type']}\n  application target: ${values['application-target'] ?? 'n/a'}\n  UI framework: ${values['ui-framework'] ?? 'n/a'}\n  infrastructure: ${values['infrastructure-config'] === undefined ? 'none' : 'configured'}\n  license: ${values.license}\n  npm: ${values['release-profile']}\n  GitHub: ${values['github-visibility']}\n  initialize: ${values['publish-initial-git'] === true ? 'publish' : values['reconcile-github'] === true ? 'adopt/create' : 'local only'}\n`,
  );
  const confirmation = await askTerminalQuestionAsync(terminal, 'Create this project? [y/N] ');
  if (!/^y(?:es)?$/iu.test(confirmation.trim())) throw new Error('Bootstrap cancelled.');
}

/*** Reject a line prompt when the terminal receives an interactive cancellation signal. */
async function askTerminalQuestionAsync(terminal: Terminal, prompt: string): Promise<string> {
  return await new Promise((resolveAnswer, rejectAnswer) => {
    const finish = (complete: () => void) => {
      terminal.off('SIGINT', cancel);
      complete();
    };
    const cancel = () => finish(() => rejectAnswer(new Error('Bootstrap cancelled.')));
    terminal.once('SIGINT', cancel);
    terminal.question(prompt).then(
      (answer) => finish(() => resolveAnswer(answer)),
      (error: unknown) =>
        finish(() => rejectAnswer(error instanceof Error ? error : new Error(String(error)))),
    );
  });
}

/*** Read a previously collected string without accepting missing interactive identity. */
function requiredValue(values: BootstrapValues, field: string): string {
  const value = values[field];
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`Supply ${field}.`);
  return value;
}
