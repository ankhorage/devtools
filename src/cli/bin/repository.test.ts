import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

test('accepts existing aggregate repository status syntax', async () => {
  const target = await mkdtemp(join(tmpdir(), 'devtools-repository-bin-'));
  const repositoryRoot = new URL('../../../', import.meta.url).pathname;

  try {
    const process = Bun.spawn(['bun', 'src/cli/bin/repository.ts', 'status', target], {
      cwd: repositoryRoot,
      stderr: 'pipe',
      stdout: 'pipe',
    });

    expect(await process.exited).toBe(1);
    expect(await new Response(process.stdout).text()).toContain('package.json missing');
    expect(await new Response(process.stderr).text()).toBe('');
  } finally {
    await rm(target, { force: true, recursive: true });
  }
});
