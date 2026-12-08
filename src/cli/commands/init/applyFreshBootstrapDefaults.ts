import { requiredBootstrapString } from './createBootstrapManifest.js';
import { validateBootstrapPackageName } from './validateBootstrapPackageName.js';

/*** Validate the package name and default summary and purpose from the single description. */
export function applyFreshBootstrapDefaults(
  values: Record<string, string | boolean | undefined>,
): Record<string, string | boolean | undefined> {
  const message = validateBootstrapPackageName(requiredBootstrapString(values.name, '--name'));
  if (message !== undefined) throw new Error(`Invalid --name: ${message}`);
  return {
    ...values,
    summary: values.summary ?? values.description,
    purpose: values.purpose ?? values.description,
  };
}
