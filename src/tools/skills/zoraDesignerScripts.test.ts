import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'bun:test';

import { inspectOwnerRequirements } from './assets/zora-designer/scripts/owner-api.ts';
import {
  createAssetFixture,
  createFixtureManifest,
  ICON_SVG,
  IMAGE_PNG,
} from './assetTestFixture.js';
import {
  COLOR_THEORY_FIXTURE_SOURCE,
  CONTRACTS_FIXTURE_SOURCE,
  createThemeConfig,
  TEMPLATES_FIXTURE_SOURCE,
  ZORA_METADATA_FIXTURE_SOURCE,
  ZORA_THEME_FIXTURE_SOURCE,
} from './zoraDesignerOwnerFixtures.js';

const OWNER_SCRIPT = resolve('src/tools/skills/assets/zora-designer/scripts/owner-api.ts');
const AUDIT_SCRIPT = resolve('src/tools/skills/assets/zora-designer/scripts/audit.ts');
const SCAFFOLD_SCRIPT = resolve(
  'src/tools/skills/assets/zora-designer/scripts/scaffold-template.ts',
);
const OWNER_RELEASES = inspectOwnerRequirements();
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

describe('zora-designer owner API orchestration', () => {
  it('reports actionable missing and outdated released-owner diagnostics', async () => {
    const missingTarget = await createTarget('fixture');
    const missing = await runScript(OWNER_SCRIPT, ['inspect'], missingTarget);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain('zora-designer requires @ankhorage/');
    expect(missing.stderr).toContain('normal Renovate/release workflow');

    const outdatedTarget = await createOwnerFixture(
      previousMajorVersion(OWNER_RELEASES.templates.minimumVersion),
    );
    const outdated = await runScript(OWNER_SCRIPT, ['inspect'], outdatedTarget);
    expect(outdated.exitCode).toBe(1);
    expect(outdated.stderr).toContain('is outdated');
  });

  it('composes owner themes and preserves unresolved semantic regions as capability gaps', async () => {
    const target = await createOwnerFixture();
    const inputPath = join(target, 'design-input.json');
    await writeJson(inputPath, {
      authoringState: 'release',
      category: 'business_productivity',
      name: 'Evidence Board',
      navigator: {
        initialRouteName: 'index',
        routes: [{ name: 'index', screenId: 'home' }],
        type: 'stack',
      },
      regions: [
        {
          component: 'Text',
          evidenceId: 'image-1:title',
          id: 'title',
          props: { text: 'Evidence Board' },
          requestedCapability: 'Screen heading',
          screenId: 'home',
        },
        {
          evidenceId: 'image-1:map',
          id: 'unsupported-map',
          ownerIssueUrl: 'https://github.com/ankhorage/zora/issues/999',
          requestedCapability: 'Interactive evidence map',
          screenId: 'home',
        },
      ],
      screens: {
        home: { id: 'home', name: 'Home', root: { children: [], id: 'home-root', type: 'View' } },
      },
      slug: 'evidence-board',
      theme: { recipes: { components: { Card: { variant: 'outlined' } } } },
    });

    const result = await runScript(OWNER_SCRIPT, ['compose', inputPath], target);
    expect(result.exitCode).toBe(0);
    const output = JSON.parse(result.stdout) as {
      applicationGate: string;
      capabilityGaps: { requestedCapability: string }[];
      composition: {
        authoringState: string;
        manifest: { screens: Record<string, { root: ScreenNode }> };
      };
      computedTheme: { dark: { surfaceTheme: object }; light: { surfaceTheme: object } };
      requestedAuthoringState: string;
    };
    const children = output.composition.manifest.screens.home.root.children ?? [];
    expect(children.map((node) => node.type)).toEqual(['Text', 'Box']);
    expect(output.applicationGate).toBe('pass');
    expect(output.requestedAuthoringState).toBe('release');
    expect(output.composition.authoringState).toBe('release');
    expect(output.capabilityGaps[0]?.requestedCapability).toBe('Interactive evidence map');
    expect(output.computedTheme.light.surfaceTheme).toBeDefined();
    expect(output.computedTheme.dark.surfaceTheme).toBeDefined();
  });
});

describe('zora-designer owner repository discovery', () => {
  it('discovers migrated Chess, Game, and Tabletop components from core ZORA metadata', async () => {
    const target = await createOwnerFixture();
    const result = await runScript(OWNER_SCRIPT, ['inspect'], target);

    expect(result.exitCode).toBe(0);
    const output = JSON.parse(result.stdout) as {
      components: string[];
      versions: Record<string, string>;
    };
    expect(output.components).toContain('ChessBoard');
    expect(output.components).toContain('GameField');
    expect(output.components).toContain('TabletopTable');
  });

  it('reports interaction choices from their released owners', async () => {
    const target = await createOwnerFixture();
    const result = await runScript(OWNER_SCRIPT, ['inspect'], target);
    expect(result.exitCode).toBe(0);
    const output = JSON.parse(result.stdout) as {
      appCategories: string[];
      categoryPresets: Record<string, { category: string; density: string }>;
      events: { component: string; description: string; eventType: string; label: string }[];
      harmonies: { description: string; id: string; label: string }[];
      harmonyIds: string[];
      navigatorTypes: string[];
      tonePairs: { id: string; mode: string }[];
    };
    expect(output.appCategories).toEqual(['business_productivity']);
    expect(output.categoryPresets.business_productivity).toMatchObject({
      category: 'business_productivity',
      density: 'compact',
    });
    expect(output.harmonyIds).toEqual(['monochromatic', 'complementary']);
    expect(output.harmonies).toEqual([
      { description: 'One hue.', id: 'monochromatic', label: 'Monochromatic' },
      { description: 'Opposing hues.', id: 'complementary', label: 'Complementary' },
    ]);
    expect(output.tonePairs).toEqual([
      { id: 'jewel-on-neutral-light', mode: 'light' },
      { id: 'pastel-on-neutral-dark', mode: 'dark' },
    ]);
    expect(output.navigatorTypes).toEqual(['stack', 'tabs', 'drawer']);
    expect(output.events).toContainEqual({
      component: 'Text',
      description: 'Text was pressed.',
      eventType: 'text.press',
      label: 'Press',
    });
  });

  it('uses the current package public export when the target is the owner repository', async () => {
    const target = await createOwnerFixture();
    await writeJson(join(target, 'package.json'), {
      exports: { '.': './index.js', './package.json': './package.json' },
      name: '@ankhorage/templates',
      type: 'module',
      version: OWNER_RELEASES.templates.minimumVersion,
    });
    await writeFile(join(target, 'index.js'), TEMPLATES_FIXTURE_SOURCE);

    const result = await runScript(OWNER_SCRIPT, ['inspect'], target);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`"templates": "${OWNER_RELEASES.templates.minimumVersion}"`);
  });
});

describe('zora-designer evidence and artifact calculation', () => {
  it('keeps URL/image-series evidence limits and serializes deterministic weighted results', async () => {
    const target = await createTarget('fixture');
    const inputPath = join(target, 'audit-input.json');
    const outputA = join(target, 'zora-designer-a.md');
    const outputB = join(target, 'zora-designer-b.md');
    const evidence = [
      createEvidence('url-runtime', 'url', 'high', 1, 'Keyboard focus was captured in-browser.'),
      createEvidence('image-1', 'image', 'medium', 0.67, 'First ordered screen image.'),
      createEvidence('image-2', 'image', 'medium', 0.67, 'Second ordered screen image.'),
    ];
    await writeJson(inputPath, {
      auditInput: {
        criteria: {
          R01: {
            'purpose-and-primary-task': assessedCriterion('pass', ['image-1']),
          },
          R06: {
            'normal-and-large-text': assessedCriterion('major', ['image-1', 'image-2']),
          },
        },
        evidence,
        findings: [
          {
            confidence: 'medium',
            criterionId: 'normal-and-large-text',
            evidence: 'Muted body text is visibly weak in both ordered images.',
            evidenceIds: ['image-1', 'image-2'],
            evidenceLevel: 'observed',
            expected: 'Body text must meet measured contrast requirements.',
            fix: 'Correct the shared muted text token in the owning theme pipeline.',
            id: 'ZD-R06-001',
            impact: 'Readers may be unable to distinguish essential content.',
            location: 'screen-1/body-copy',
            relatedRules: ['R17'],
            rootCause: 'muted-text-token',
            rule: 'R06',
            severity: 'major',
            verification: 'Measure the computed pair in both modes and recapture both screens.',
          },
        ],
        releaseGates: {
          RG07: {
            criteria: {
              'owner-diagnostics-pass': {
                applicable: true,
                evidenceIds: ['url-runtime'],
                reason: 'The captured owner diagnostic blocks runtime application.',
                status: 'fail',
              },
            },
          },
        },
      },
      source: {
        evidence,
        inputs: ['https://example.test', 'screen-1.png', 'screen-2.png'],
        mode: 'audit',
      },
      status: 'audited',
      userNotes: 'Preserve this note exactly.',
    });

    expect((await runScript(AUDIT_SCRIPT, ['audit', inputPath, outputA], target)).exitCode).toBe(0);
    expect((await runScript(AUDIT_SCRIPT, ['audit', inputPath, outputB], target)).exitCode).toBe(0);
    const artifact = await readFile(outputA, 'utf8');
    expect(await readFile(outputB, 'utf8')).toBe(artifact);
    expect(artifact).toContain('"score": 65');
    expect(artifact).toContain('"coverage": 4');
    expect(artifact).toContain('"scoreImpact": 1.5');
    expect(artifact).toContain('"releaseGate": "fail"');
    expect(artifact).toContain('First ordered screen image.');
    expect(artifact).toContain('Second ordered screen image.');
    expect(artifact).toContain('Preserve this note exactly.');
  });
});

describe('zora-designer Templates scaffolding', () => {
  it('validates a ready manifest and writes one portable template plus generated discovery', async () => {
    const target = await createOwnerFixture();
    await writeJson(join(target, 'package.json'), {
      exports: { '.': './index.js', './package.json': './package.json' },
      name: '@ankhorage/templates',
      type: 'module',
      version: OWNER_RELEASES.templates.minimumVersion,
    });
    await writeFile(join(target, 'index.js'), TEMPLATES_FIXTURE_SOURCE);
    const categoryDirectory = join(target, 'src/templates/categories/business-productivity');
    await mkdir(categoryDirectory, { recursive: true });
    await writeFile(
      join(target, 'src/templates/catalog.ts'),
      'export interface TemplateDefinition {}\n',
    );
    const scaffoldInput = join(target, 'scaffold-input.json');
    const assets = await createAssetFixture(target);
    await writeJson(scaffoldInput, {
      assetBundlePath: 'design-assets.json',
      category: 'business_productivity',
      manifest: { ...createFixtureManifest(createThemeConfig()), ...assets.manifest },
      slug: 'evidence-board',
      targetDirectory: target,
    });

    const result = await runScript(SCAFFOLD_SCRIPT, [scaffoldInput], target);
    expect(result).toMatchObject({ exitCode: 0, stderr: '' });
    const templateDirectory = join(categoryDirectory, 'evidence-board');
    const manifestSource = await readFile(join(templateDirectory, 'createAppManifest.ts'), 'utf8');
    expect(manifestSource).toContain('export default function createAppManifest()');
    expect((await stat(join(templateDirectory, 'assets/screens'))).isDirectory()).toBe(true);
    expect((await stat(join(templateDirectory, 'assets/images'))).isDirectory()).toBe(true);
    expect(await readFile(join(templateDirectory, 'assets/images/svg/book.svg'), 'utf8')).toBe(
      ICON_SVG,
    );
    expect(await readFile(join(templateDirectory, 'assets/images/cover.png'))).toEqual(IMAGE_PNG);
    const catalog = await readFile(join(target, 'src/templates/catalog.generated.ts'), 'utf8');
    expect(catalog).toContain("category: 'business_productivity'");
    expect(catalog).toContain("slug: 'evidence-board'");
    expect((await runScript(SCAFFOLD_SCRIPT, [scaffoldInput], target)).exitCode).toBe(1);
  });
});

interface ScreenNode {
  id: string;
  type: string;
  children?: ScreenNode[];
}

/*** Create one temporary package root for portable script tests. */
async function createTarget(name: string): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-zora-designer-');
  temporaryDirectories.push(target);
  await writeJson(join(target, 'package.json'), { name, type: 'module' });
  return target;
}

/*** Create released-owner package fixtures with the exact public subpaths used by the skill. */
async function createOwnerFixture(
  templatesVersion = OWNER_RELEASES.templates.minimumVersion,
): Promise<string> {
  const target = await createTarget('fixture');
  await writeFixturePackage(
    target,
    '@ankhorage/color-theory',
    OWNER_RELEASES.colorTheory.minimumVersion,
    { '.': './index.js', './package.json': './package.json' },
    COLOR_THEORY_FIXTURE_SOURCE,
  );
  await writeFixturePackage(
    target,
    '@ankhorage/contracts',
    OWNER_RELEASES.contracts.minimumVersion,
    { '.': './index.js', './package.json': './package.json' },
    CONTRACTS_FIXTURE_SOURCE,
  );
  await writeFixturePackage(
    target,
    '@ankhorage/templates',
    templatesVersion,
    {
      '.': './index.js',
      './package.json': './package.json',
    },
    TEMPLATES_FIXTURE_SOURCE,
  );
  await writeFixturePackage(target, '@ankhorage/zora', OWNER_RELEASES.zora.minimumVersion, {
    './metadata': './metadata.js',
    './package.json': './package.json',
    './theme': './theme.js',
  });
  const zoraDirectory = join(target, 'node_modules/@ankhorage/zora');
  await writeFile(join(zoraDirectory, 'theme.js'), ZORA_THEME_FIXTURE_SOURCE);
  await writeFile(join(zoraDirectory, 'metadata.js'), ZORA_METADATA_FIXTURE_SOURCE);
  return target;
}

/*** Derive an older incompatible release without duplicating an owner version literal. */
function previousMajorVersion(version: string): string {
  const major = Number(version.split('.')[0]);
  return `${Math.max(0, major - 1)}.0.0`;
}

/*** Write one ESM package fixture under the target's node_modules tree. */
async function writeFixturePackage(
  target: string,
  packageName: string,
  version: string,
  exports: Record<string, string>,
  indexSource = '',
): Promise<void> {
  const packageDirectory = join(target, 'node_modules', packageName);
  await mkdir(packageDirectory, { recursive: true });
  await writeJson(join(packageDirectory, 'package.json'), {
    exports,
    name: packageName,
    type: 'module',
    version,
  });
  if (indexSource !== '') await writeFile(join(packageDirectory, 'index.js'), indexSource);
}

/*** Run one packaged skill script and collect stable text output. */
async function runScript(
  script: string,
  arguments_: string[],
  cwd: string,
): Promise<{ exitCode: number; stderr: string; stdout: string }> {
  const process = Bun.spawn({
    cmd: ['bun', script, ...arguments_],
    cwd,
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);
  return { exitCode, stderr, stdout };
}

/*** Write deterministic JSON test input. */
async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

/*** Create one complete evidence record with an explicit confidence factor. */
function createEvidence(
  id: string,
  kind: string,
  confidence: string,
  confidenceFactor: number,
  observation: string,
): Record<string, unknown> {
  return {
    confidence,
    confidenceFactor,
    evidenceLevel: kind === 'url' ? 'measured' : 'observed',
    id,
    kind,
    limitations: kind === 'url' ? [] : ['Invisible behavior is not assessable.'],
    location: id,
    observation,
    reproduction: `Open ${id}`,
  };
}

/*** Create one assessed criterion that derives confidence from essential evidence. */
function assessedCriterion(status: string, evidenceIds: string[]): Record<string, unknown> {
  return {
    applicable: true,
    essentialEvidenceIds: evidenceIds,
    evidenceIds,
    reason: 'Supported by the referenced evidence.',
    status,
  };
}

/*** Create the compact theme configuration returned by the owner fixture. */
