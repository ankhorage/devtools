import { planStarterInfrastructure } from '@ankhorage/infra';

/*** Render the released Infra provider catalog for one explicit interactive selection. */
export function renderInfrastructureCatalog(): string {
  const providers = planStarterInfrastructure().providerGroups.flatMap(
    ({ providers }) => providers,
  );
  const unique = [...new Map(providers.map((provider) => [provider.id, provider])).values()];
  return unique
    .map(({ id, kind, packageName }) => `  - ${id} (${kind}, ${packageName})`)
    .join('\n');
}
