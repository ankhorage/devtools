/*** Render the TypeScript config inheritance with an optional repository-owned source compiler config. */
export function renderExtends(
  sourceCompilerConfig: string | undefined,
): readonly string[] | string {
  return sourceCompilerConfig === undefined
    ? './tsconfig.base.json'
    : ['./tsconfig.base.json', `./${sourceCompilerConfig}`];
}
