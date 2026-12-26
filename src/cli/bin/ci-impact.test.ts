import { expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import ts from 'typescript';

test('the compiled ci-impact binary is directly executable', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'devtools-ci-impact-bin-'));
  const binary = join(directory, 'cli', 'bin', 'ci-impact.js');

  try {
    const source = await readFile(new URL('./ci-impact.ts', import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });

    await mkdir(join(directory, 'cli', 'bin'), { recursive: true });
    await writeFile(join(directory, 'package.json'), '{"type":"module"}');
    await writeFile(
      join(directory, 'ci-impact.js'),
      'export const runCiImpact = (argv) => console.log(JSON.stringify(argv));\n',
    );
    await mkdir(join(directory, 'features', 'ci-impact'), { recursive: true });
    await writeFile(
      join(directory, 'features', 'ci-impact', 'verifyExternalAcceptanceAsync.js'),
      'export const verifyExternalAcceptanceAsync = async () => {};\n',
    );
    await writeFile(binary, outputText);
    await chmod(binary, 0o755);

    const child = Bun.spawn([binary, 'plan'], { stderr: 'pipe', stdout: 'pipe' });

    expect(await child.exited).toBe(0);
    expect(await new Response(child.stdout).text()).toBe('["plan"]\n');
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
