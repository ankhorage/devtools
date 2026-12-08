import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type InfraManifest, parseInfraManifest } from '@ankhorage/contracts/infra';
import {
  materializeStarterInfrastructureAsync,
  planStarterInfrastructure,
  type ResolveStarterPackageVersionAsync,
  type StarterInfrastructureInput,
  type StarterInfrastructurePlan,
} from '@ankhorage/infra';
import {
  createExpoProjectMaterializer,
  createProjectRepositoryFileSystemAsync,
  materializePlainExpoAppAsync,
  projects,
} from '@ankhorage/projects';
import { resolveTemplate } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

const MINIMAL_APPLICATION_TEMPLATE = {
  category: 'utilities_tools',
  slug: 'minimal-application',
} as const;
const UNIVERSAL_EXPO_NAVIGATOR = {
  bindings: { guards: {}, screens: {} },
  expoRouterVersion: '58.0.34',
  platform: 'web',
} as const;

interface MaterializeApplicationStarterInput {
  readonly infrastructure: StarterInfrastructurePlan;
  readonly name: string;
  readonly projectSlug: string;
  readonly targetDirectory: string;
  readonly uiFramework: 'none' | 'zora';
  readonly version: string;
  readonly resolvePackageVersionAsync?: ResolveStarterPackageVersionAsync;
}

interface MaterializedApplicationStarter {
  readonly files: readonly string[];
  readonly packageDependencies: readonly { readonly name: string; readonly version: string }[];
}

/*** Parse and validate explicit infrastructure input through the released catalog planner. */
export function planApplicationInfrastructure(infrastructureConfiguration: string | undefined) {
  const environment = parseInfrastructureEnvironment(infrastructureConfiguration);
  const plan = planStarterInfrastructure(environment === undefined ? {} : { environment });
  if (plan.diagnostics.length > 0) {
    throw new Error(plan.diagnostics.map(({ message }) => message).join(' '));
  }
  return plan;
}

/*** Materialize the selected released Universal Expo application through the Projects owner API. */
export async function materializeApplicationStarterAsync(
  input: MaterializeApplicationStarterInput,
): Promise<MaterializedApplicationStarter> {
  const application =
    input.uiFramework === 'none'
      ? await materializePlainExpoAppAsync({
          project: { name: input.name, slug: input.projectSlug, version: input.version },
          targetDirectory: input.targetDirectory,
        })
      : await materializeZoraApplicationAsync(input);
  const infrastructure = await materializeStarterInfrastructureAsync({
    ...(input.infrastructure.configuration === undefined
      ? {}
      : { environment: input.infrastructure.configuration }),
    ...(input.resolvePackageVersionAsync === undefined
      ? {}
      : { resolvePackageVersionAsync: input.resolvePackageVersionAsync }),
    targetDirectory: input.targetDirectory,
  });
  return {
    files: [...application.files, ...infrastructure.files],
    packageDependencies: infrastructure.packageDependencies,
  };
}

/*** Materialize the released ZORA route through the Projects owner API. */
async function materializeZoraApplicationAsync(
  input: MaterializeApplicationStarterInput,
): Promise<{ readonly files: readonly string[] }> {
  const template = resolveTemplate(
    MINIMAL_APPLICATION_TEMPLATE.category,
    MINIMAL_APPLICATION_TEMPLATE.slug,
  );
  const sourceManifest = template.createAppManifest();
  const manifest = {
    ...sourceManifest,
    infra: resolveStarterAppManifestInfrastructure(
      sourceManifest.infra,
      input.infrastructure.configuration,
    ),
    metadata: { ...sourceManifest.metadata, name: input.name, slug: input.projectSlug },
  };
  const projectStore = await mkdtemp(join(tmpdir(), 'ankhorage-devtools-projects-'));
  try {
    const repository = await createProjectRepositoryFileSystemAsync({ directory: projectStore });
    const created = await projects.create(repository, { name: input.name });
    const saved = await projects.save(repository, {
      expectedRevisionId: null,
      id: created.id,
      manifest,
    });
    if (saved === null) {
      throw new Error('Projects could not save the starter application revision.');
    }
    const revision = saved.manifest.revisions.at(0);
    if (revision === undefined)
      throw new Error('Projects did not create the starter application revision.');
    const materializer = createExpoProjectMaterializer({
      navigator: UNIVERSAL_EXPO_NAVIGATOR,
      targetDirectory: input.targetDirectory,
      template: MINIMAL_APPLICATION_TEMPLATE,
    });
    return await materializer.materializeAsync({ project: saved, revision });
  } finally {
    await rm(projectStore, { force: true, recursive: true });
  }
}

/*** Keep the generated ZORA manifest aligned with the exact configured Infra artifact. */
function resolveStarterAppManifestInfrastructure(
  templateInfrastructure: InfraManifest,
  environment: StarterInfrastructurePlan['configuration'],
): InfraManifest {
  if (environment === undefined) return templateInfrastructure;
  const parsed = parseInfraManifest({ environments: { local: environment }, modules: {} });
  if (parsed.ok) return parsed.value;
  throw new Error(parsed.diagnostics.map(({ message }) => message).join(' '));
}

/*** Accept an explicit JSON object only; the Infra planner owns canonical schema validation. */
function parseInfrastructureEnvironment(
  infrastructureConfiguration: string | undefined,
): StarterInfrastructureInput['environment'] | undefined {
  if (infrastructureConfiguration === undefined) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(infrastructureConfiguration);
  } catch {
    throw new Error('--infrastructure-config must be valid JSON.');
  }
  if (!isRecord(value)) throw new Error('--infrastructure-config must be a JSON object.');
  return value;
}
