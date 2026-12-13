import type { ManagedFileDefinition } from '../../features/managed-files/managedFiles.js';

import { renderLaunchConfigAsync } from './renderLaunchConfigAsync.js';

export const vscodeManagedFiles = [
  {
    relativePath: '.vscode/settings.json',
    sourceUrl: new URL('./files/settings.json', import.meta.url),
  },
  {
    relativePath: '.vscode/extensions.json',
    sourceUrl: new URL('./files/extensions.json', import.meta.url),
  },
  {
    relativePath: '.vscode/launch.json',
    render: renderLaunchConfigAsync,
  },
] as const satisfies readonly ManagedFileDefinition[];
