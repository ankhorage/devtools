/*** Order manifest scripts with the canonical package JSON natural-key policy. */
export function sortScripts(scripts: Record<string, unknown>): Record<string, unknown> {
  const collator = new Intl.Collator('en', { numeric: true });
  return Object.fromEntries(
    Object.entries(scripts).toSorted(([left], [right]) => collator.compare(left, right)),
  );
}
