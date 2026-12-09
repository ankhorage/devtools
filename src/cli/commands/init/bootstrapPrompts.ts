import prompts, { type PromptObject } from 'prompts';

export type BootstrapValues = Record<string, string | boolean | undefined>;
export interface Choice<Value extends string> {
  readonly title: string;
  readonly value: Value;
}

/*** Ask for one missing text field while preserving a caller-provided CLI argument. */
export async function askMissingTextAsync(
  values: BootstrapValues,
  field: string,
  message: string,
  initial: string,
  options: { readonly validate?: (answer: string) => boolean | string } = {},
): Promise<BootstrapValues> {
  if (typeof new Map(Object.entries(values)).get(field) === 'string') return values;
  const answer = await askAsync(
    { type: 'text', message, initial, ...(options.validate ? { validate: options.validate } : {}) },
    initial,
  );
  return { ...values, [field]: answer.trim() };
}

/*** Select an option only when the corresponding explicit CLI argument is absent. */
export async function selectMissingOptionAsync(
  values: BootstrapValues,
  field: string,
  message: string,
  choices: readonly Choice<string>[],
  defaultValue: string,
): Promise<BootstrapValues> {
  if (typeof new Map(Object.entries(values)).get(field) === 'string') return values;
  return { ...values, [field]: await selectOptionAsync(message, choices, defaultValue) };
}

/*** Select one option with the native menu, skipping menus that offer no choice. */
export async function selectOptionAsync(
  message: string,
  choices: readonly Choice<string>[],
  defaultValue: string,
): Promise<string> {
  if (choices.length === 1) return choices[0].value;
  const answer = await askAsync(
    {
      type: 'select',
      message,
      choices: [...choices],
      initial: Math.max(
        0,
        choices.findIndex(({ value }) => value === defaultValue),
      ),
    },
    defaultValue,
  );
  return answer;
}

/*** Ask one native prompt and return its string answer, cancelling the whole bootstrap on Ctrl+C. */
export async function askAsync(
  question: Omit<PromptObject<'value'>, 'name'>,
  fallback: string,
): Promise<string> {
  const answers = await prompts(
    { ...question, name: 'value' },
    {
      onCancel: cancelBootstrap,
    },
  );
  return typeof answers.value === 'string' ? answers.value : fallback;
}

/*** Abort bootstrap before any file is created when the user cancels a prompt. */
export function cancelBootstrap(): never {
  throw new Error('Bootstrap cancelled.');
}
