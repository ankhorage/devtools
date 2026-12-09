import ts from 'typescript';

/*** Accept only equivalent TypeScript syntax and canonical formatter output. */
export function isEquivalentCiSource(
  path: string,
  previous: string,
  current: string,
  normalize: (source: string) => string,
): boolean {
  if (
    !isSupportedSource(path) ||
    hasSensitiveDirective(previous) ||
    hasSensitiveDirective(current)
  ) {
    return false;
  }
  const previousSyntax = readSyntax(path, previous);
  const currentSyntax = readSyntax(path, current);
  return (
    previousSyntax !== undefined &&
    previousSyntax === currentSyntax &&
    normalize(previous) === normalize(current)
  );
}

/*** Restrict reuse to regular application and package TypeScript implementation files. */
function isSupportedSource(path: string): boolean {
  return (
    /^src\/(?:[\w@.-]+\/)*[\w.-]+\.tsx?$/u.test(path) &&
    !/\.(?:d|test|spec|config)\.tsx?$/u.test(path) &&
    !/(?:^|\/)(?:tests?|__tests__|__fixtures__|fixtures|config)\//u.test(path)
  );
}

/*** Reject line-sensitive compiler, linter, bundler and documentation directives. */
function hasSensitiveDirective(source: string): boolean {
  return /\/\/\/|@(?:ts-|jsx|type|satisfies|readme|usage|config|title|see|security|performance)|eslint|prettier|istanbul|coverage|sourceMappingURL|sourceURL|webpack|vite-ignore|__PURE__|__NO_SIDE_EFFECTS__|c8 ignore|biome-ignore/iu.test(
    source,
  );
}

/*** Parse before printing to distinguish formatting from syntax and ASI changes. */
function readSyntax(path: string, source: string): string | undefined {
  const result = ts.transpileModule(source, {
    fileName: path,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
    },
  });
  if (
    result.diagnostics?.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  ) {
    return undefined;
  }
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  return ts.createPrinter({ removeComments: false }).printFile(parsed);
}
