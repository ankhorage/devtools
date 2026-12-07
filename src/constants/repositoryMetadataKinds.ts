import type { RepositoryMetadataKind } from '@ankhorage/contracts/metadata';

// `Record` makes this exhaustive: Contracts adding or removing a kind fails type checking here.
const kindPresence = {
  adapter: true,
  application: true,
  configuration: true,
  contract: true,
  infrastructure: true,
  library: true,
  tooling: true,
  website: true,
} as const satisfies Record<RepositoryMetadataKind, true>;

/*** Canonical repository kinds in presentation order, derived from the Contracts vocabulary. */
export const repositoryMetadataKinds = Object.keys(kindPresence) as RepositoryMetadataKind[];
