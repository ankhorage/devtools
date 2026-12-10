import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { runBunCommandAsync } from './runBunCommandAsync.js';

type BunCommandRunner = (args: readonly string[], targetDirectory: string) => Promise<void>;

/*** Refresh every Ankhorage package in a Bun lock within declared ranges without changing manifest ownership. */
export async function refreshAnkhorageBunResolutionsAsync(
  targetDirectory: string,
  runCommand: BunCommandRunner = runBunCommandAsync,
): Promise<void> {
  const packagePath = resolve(targetDirectory, 'package.json');
  const manifest = await readFile(packagePath, 'utf8');

  await runCommand(['install', '--lockfile-only', '--ignore-scripts'], targetDirectory);
  try {
    await runCommand(
      ['update', '@ankhorage/*', '--lockfile-only', '--ignore-scripts'],
      targetDirectory,
    );
  } finally {
    await writeFile(packagePath, manifest, 'utf8');
  }

  await runCommand(['install', '--lockfile-only', '--ignore-scripts'], targetDirectory);
}
