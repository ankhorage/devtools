import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import sharp from 'sharp';

import { readCurrentDevtoolsVersion } from '../package/index.js';

import { inspectOwnerRequirements } from './assets/zora-designer/scripts/owner-api.ts';
import { syncManagedSkills } from './managed.js';
import {
  COLOR_THEORY_FIXTURE_SOURCE,
  CONTRACTS_FIXTURE_SOURCE,
  TEMPLATES_FIXTURE_SOURCE,
  ZORA_METADATA_FIXTURE_SOURCE,
  ZORA_THEME_FIXTURE_SOURCE,
} from './zoraDesignerOwnerFixtures.js';

const ANALYZE_SCREEN_SCRIPT = resolve(
  'src/tools/skills/assets/zora-designer/scripts/analyze-screen.ts',
);
const DEVTOOLS_SOURCE_ROOT = resolve(import.meta.dir, '../../..');
const OWNER_RELEASES = inspectOwnerRequirements();
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

it('derives a canonical ScreenSpec through released Image recognition primitives', async () => {
  const target = await createOwnerFixture();
  await linkDevtoolsSource(target);
  const inputPath = await writeScreenAnalysisInput(target, {
    id: 'home',
    name: 'Home',
    title: 'Home',
  });

  const result = await runScript([inputPath], target);
  expect(result).toMatchObject({ exitCode: 0, stderr: '' });
  const output = JSON.parse(result.stdout) as {
    componentNames: string[];
    confidence: number;
    diagnostics: { kind: string }[];
    graph: { root: { children: unknown[]; id: string } };
    owners: { image: string };
    screen: { id: string; name: string; root: { id: string; type: string } };
    unresolvedComponentName: string;
  };
  expect(output.screen).toMatchObject({ id: 'home', name: 'Home' });
  expect(output.screen.root).toMatchObject({ id: 'home-screen', type: 'Screen' });
  expect(output.owners.image).toMatch(/^0\.\d+\.\d+/);
  expect(output.graph.root.id).toBe('image');
  expect(output.graph.root.children.length).toBeGreaterThan(0);
  expect(output.componentNames).toContain('Screen');
  expect(output.unresolvedComponentName).toBe('MissingElement');
  expect(output.confidence).toBeGreaterThan(0);
  expect(Array.isArray(output.diagnostics)).toBe(true);
});

it('uses core Tabletop metadata when OCR is not requested', async () => {
  const target = await createOwnerFixture();
  await linkDevtoolsSource(target);
  const inputPath = await writeScreenAnalysisInput(target, { id: 'table', name: 'Table' });

  const result = await runScript([inputPath], target);
  expect(result.exitCode).toBe(0);
  const output = JSON.parse(result.stdout) as {
    componentNames: string[];
    owners: { zora: string };
  };
  expect(output.componentNames).toContain('TabletopTable');
  expect(output.owners.zora).toBe(OWNER_RELEASES.zora.minimumVersion);
});

it('requires ocr.langPath whenever OCR is enabled', async () => {
  const target = await createOwnerFixture();
  await linkDevtoolsSource(target);
  const inputPath = await writeScreenAnalysisInput(
    target,
    { id: 'home', name: 'Home' },
    {
      language: 'eng',
    },
  );

  const result = await runScript([inputPath], target);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('ocr.langPath');
});

it('completes geometry recognition with an OCR diagnostic when local trained data is unavailable', async () => {
  const target = await createOwnerFixture();
  await linkDevtoolsSource(target);
  const inputPath = await writeScreenAnalysisInput(
    target,
    { id: 'home', name: 'Home' },
    { langPath: join(target, 'missing-tessdata'), language: 'eng' },
  );

  const result = await runScript([inputPath], target);
  expect(result.exitCode).toBe(0);
  const output = JSON.parse(result.stdout) as {
    diagnostics: { kind: string; message: string }[];
    graph: { root: { children: unknown[] } };
    screen: { root: { type: string } };
  };
  expect(output.graph.root.children.length).toBeGreaterThan(0);
  expect(output.screen.root.type).toBe('Screen');
  const ocrDiagnostic = output.diagnostics.find((diagnostic) => diagnostic.kind === 'ocr');
  expect(ocrDiagnostic?.message).toContain('OCR evidence was unavailable');
});

it('fails clearly when the target does not have Devtools installed', async () => {
  const target = await createOwnerFixture();
  const inputPath = await writeScreenAnalysisInput(target, { id: 'home', name: 'Home' });

  const result = await runScript([inputPath], target);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('requires the target repository to have @ankhorage/devtools');
});

it('fails clearly when installed Devtools does not provide Image recognition', async () => {
  const target = await createOwnerFixture();
  await writeFixturePackage(target, '@ankhorage/devtools', '1.0.0', {
    './package.json': './package.json',
  });
  const inputPath = await writeScreenAnalysisInput(target, { id: 'home', name: 'Home' });

  const result = await runScript([inputPath], target);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('requires @ankhorage/image');
});

it('synchronizes recognition assets through managed skill ownership', async () => {
  const target = await createTarget('@ankhorage/templates');
  await syncManagedSkills(target, readCurrentDevtoolsVersion(), { dryRun: false });

  expect(
    await Bun.file(join(target, '.agents/skills/zora-designer/scripts/analyze-screen.ts')).exists(),
  ).toBe(true);
  expect(
    await Bun.file(
      join(target, '.agents/skills/zora-designer/references/screen-analysis.md'),
    ).exists(),
  ).toBe(true);
});

/*** Create a temporary target with the released owner package surfaces used by zora-designer. */
async function createOwnerFixture(): Promise<string> {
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
    OWNER_RELEASES.templates.minimumVersion,
    { '.': './index.js', './package.json': './package.json' },
    TEMPLATES_FIXTURE_SOURCE,
  );
  await writeFixturePackage(target, '@ankhorage/zora', OWNER_RELEASES.zora.minimumVersion, {
    './metadata': './metadata.js',
    './package.json': './package.json',
    './theme': './theme.js',
  });
  const zoraDirectory = join(target, 'node_modules/@ankhorage/zora');
  await writeFile(join(zoraDirectory, 'metadata.js'), ZORA_METADATA_FIXTURE_SOURCE);
  await writeFile(join(zoraDirectory, 'theme.js'), ZORA_THEME_FIXTURE_SOURCE);
  return target;
}

/*** Link the current Devtools package so the copied skill resolves its declared Image dependency. */
async function linkDevtoolsSource(target: string): Promise<void> {
  const scopeDirectory = join(target, 'node_modules/@ankhorage');
  await mkdir(scopeDirectory, { recursive: true });
  await symlink(DEVTOOLS_SOURCE_ROOT, join(scopeDirectory, 'devtools'), 'dir');
}

/*** Write one screen-analysis input with a locally generated nontrivial PNG. */
async function writeScreenAnalysisInput(
  target: string,
  screen: { id: string; name: string; title?: string },
  ocr?: Record<string, unknown>,
): Promise<string> {
  const imagePath = await createScreenImage(target);
  const inputPath = join(target, 'screen-analysis-input.json');
  await writeJson(inputPath, {
    image: imagePath,
    screen,
    ...(ocr ? { ocr } : {}),
  });
  return inputPath;
}

/*** Generate one local PNG with nested outlined regions without relying on remote fixtures. */
async function createScreenImage(target: string): Promise<string> {
  const imagePath = join(target, 'screen.png');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="320">
    <rect width="240" height="320" fill="#ffffff"/>
    <rect x="20" y="20" width="200" height="120" fill="#ffffff" stroke="#000000" stroke-width="3"/>
    <rect x="40" y="40" width="60" height="40" fill="#ffffff" stroke="#000000" stroke-width="3"/>
    <rect x="20" y="180" width="200" height="100" fill="#ffffff" stroke="#000000" stroke-width="3"/>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(imagePath);
  return imagePath;
}

/*** Create one isolated package root for recognition integration tests. */
async function createTarget(name: string): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-zora-screen-analysis-');
  temporaryDirectories.push(target);
  await writeJson(join(target, 'package.json'), { name, type: 'module' });
  return target;
}

/*** Write one ESM package fixture with public exports under the target's node_modules tree. */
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

/*** Run the distributed analyzer exactly as a consumer repository invokes it. */
async function runScript(
  arguments_: string[],
  cwd: string,
): Promise<{ exitCode: number; stderr: string; stdout: string }> {
  const process = Bun.spawn({
    cmd: ['bun', ANALYZE_SCREEN_SCRIPT, ...arguments_],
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

/*** Write deterministic JSON input for one portable skill invocation. */
async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}
