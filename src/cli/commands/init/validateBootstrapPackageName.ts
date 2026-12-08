const packageNamePattern = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/u;

/*** Return a message for an invalid npm package name, or undefined when it is publishable. */
export function validateBootstrapPackageName(name: string): string | undefined {
  if (name.length > 214 || !packageNamePattern.test(name))
    return 'Enter a valid lowercase npm package name, for example @ankhorage/notification.';
  return undefined;
}
