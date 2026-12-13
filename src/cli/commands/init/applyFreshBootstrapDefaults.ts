import { requiredBootstrapString } from './createBootstrapManifest.js';
import { validateBootstrapPackageName } from './validateBootstrapPackageName.js';

/*** Validate the package name and default summary and purpose from the single description. */
export function applyFreshBootstrapDefaults(
  values: Record<string, boolean | string | undefined>,
): Record<string, boolean | string | undefined> {
  const message = validateBootstrapPackageName(requiredBootstrapString(values.name, '--name'));
  if (message !== undefined) throw new Error(`Invalid --name: ${message}`);
  return {
    ...values,
    purpose: values.purpose ?? values.description,
    summary: values.summary ?? values.description,
  };
}
