export type BootstrapReleaseProfile = 'none' | 'npm';

/*** Resolve the explicitly selected release profile before bootstrap creates release-owned files. */
export function resolveBootstrapReleaseProfile(value: string | undefined): BootstrapReleaseProfile {
  if (value === undefined || value.trim() === '') {
    throw new Error('Supply --release-profile for a new package.');
  }
  if (value === 'npm' || value === 'none') return value;
  throw new Error('Expected --release-profile to be npm or none.');
}
