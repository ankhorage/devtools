/*** Render the TypeScript config inheritance with an optional repository-owned source compiler config. */
export function renderExtends(
  sourceCompilerConfig: string | undefined,
): string | readonly string[] {
  return sourceCompilerConfig === undefined
    ? './tsconfig.base.json'
    : ['./tsconfig.base.json', `./${sourceCompilerConfig}`];
}
