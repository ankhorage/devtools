/*** Detect a mandatory-test declaration even when the surrounding unit metadata is invalid. */
export function declaresMandatoryTests(unit: unknown): boolean {
  return typeof unit === 'object' && unit !== null && 'always' in unit;
}
