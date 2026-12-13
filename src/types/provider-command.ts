import type { ManagedFileSyncResult } from '../features/managed-files/managedFiles.js';

/*** Shared process context for repository-management command adapters. */
export interface DevtoolsRepositoryCommandContext {
  readonly cwd: string;
  readonly bootstrap?: boolean;
  writeStderr(text: string): void;
  writeStdout(text: string): void;
  readonly syncDependencies?: (targetDirectory: string) => Promise<ManagedFileSyncResult>;
}

/*** Shared process context for all Devtools provider command adapters. */
export interface DevtoolsProviderCommandContext extends DevtoolsRepositoryCommandContext {
  readonly env: Readonly<Record<string, string | undefined>>;
}
