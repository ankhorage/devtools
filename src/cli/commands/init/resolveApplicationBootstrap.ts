import type { StarterInfrastructurePlan } from '@ankhorage/infra';

import { planApplicationInfrastructure } from '../../../features/repository-bootstrap/materializeApplicationStarterAsync.js';

export interface ApplicationBootstrapInput {
  readonly infrastructure: StarterInfrastructurePlan;
  readonly name: string;
  readonly projectSlug: string;
  readonly uiFramework: 'none' | 'zora';
  readonly version: string;
}

export type BootstrapProjectType = 'application' | 'package';

/*** Resolve the technical project type from `--project-type`; when omitted, an invocation that predates it keeps its `application` kind as the application route. */
export function resolveBootstrapProjectType(
  values: Record<string, string | boolean | undefined>,
): BootstrapProjectType {
  const explicit = stringValue(values['project-type']);
  if (explicit === undefined) return values.kind === 'application' ? 'application' : 'package';
  if (explicit !== 'application' && explicit !== 'package')
    throw new Error('Supply --project-type application or package.');
  return explicit;
}

/*** Resolve the released Universal Expo routes through their owner materializers. */
export function resolveApplicationBootstrap(
  values: Record<string, string | boolean | undefined>,
  fresh: boolean,
): ApplicationBootstrapInput | undefined {
  if (!fresh || resolveBootstrapProjectType(values) !== 'application') return undefined;
  const target = stringValue(values['application-target']) ?? 'universal-expo';
  if (target !== 'universal-expo')
    throw new Error('Application bootstrap supports --application-target universal-expo only.');
  const uiFramework = stringValue(values['ui-framework']) ?? 'zora';
  if (uiFramework !== 'none' && uiFramework !== 'zora')
    throw new Error('Application bootstrap supports --ui-framework zora or none.');
  const infrastructure = planApplicationInfrastructure(
    stringValue(values['infrastructure-config']),
  );
  const name = requiredApplicationString(values.name, '--name');
  const repository = requiredApplicationString(values.repository, '--repository');
  return {
    infrastructure,
    name,
    projectSlug: repository.slice(repository.indexOf('/') + 1),
    uiFramework,
    version: stringValue(values.version) ?? '0.1.0',
  };
}

/*** Retain only string-valued command inputs at text-only boundaries. */
function stringValue(value: string | boolean | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/*** Require a non-empty application identity before owner materialization. */
function requiredApplicationString(value: string | boolean | undefined, option: string): string {
  if (typeof value !== 'string' || value.trim() === '')
    throw new Error(`Supply ${option} for a new package.`);
  return value;
}
