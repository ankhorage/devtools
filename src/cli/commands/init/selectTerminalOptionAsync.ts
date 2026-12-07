import type { createInterface } from 'node:readline/promises';

export type BootstrapTerminal = ReturnType<typeof createInterface>;

interface TerminalOption<Value extends string> {
  readonly label: string;
  readonly value: Value;
}

/*** Select one explicit option with arrow keys and Enter in the native terminal. */
export async function selectTerminalOptionAsync<Value extends string>(
  terminal: BootstrapTerminal,
  label: string,
  options: readonly TerminalOption<Value>[],
): Promise<Value> {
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

/*** Render a terminal menu in place after its initial selection display. */
function renderOptions<Value extends string>(
  options: readonly TerminalOption<Value>[],
  selected: number,
  redraw: boolean,
): void {
  if (redraw) process.stdout.write(`\x1b[${options.length}A`);
  process.stdout.write(
    options.map((option, index) => `${index === selected ? '❯' : ' '} ${option.label}\n`).join(''),
  );
}

/*** Resolve one arrow-key menu choice without retaining input listeners. */
async function waitForTerminalSelectionAsync<Value extends string>(
  options: readonly TerminalOption<Value>[],
  selected: () => number,
  setSelected: (next: number) => void,
): Promise<Value> {
  return await new Promise<Value>((resolveSelection, rejectSelection) => {
    const finish = (result: () => void) => {
      process.stdin.off('data', onKey);
      result();
    };
    const onKey = (key: Buffer) => {
      const value = key.toString();
      if (value === '\u0003') finish(() => rejectSelection(new Error('Bootstrap cancelled.')));
      if (value === '\r') finish(() => resolveSelection(options[selected()].value));
      if (value === '\u001b[A') setSelected((selected() + options.length - 1) % options.length);
      if (value === '\u001b[B') setSelected((selected() + 1) % options.length);
    };
    process.stdin.on('data', onKey);
  });
}
