import { toErrorMessage } from '@ankhorage/utility/error';

/*** Preserve CLI diagnostics for both Error instances and arbitrary thrown values. */
export function formatCliError(error: unknown): string {
  return toErrorMessage(error, error instanceof Error ? '' : String(error));
}
