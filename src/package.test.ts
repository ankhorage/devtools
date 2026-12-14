import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const CARET_SEMVER_RANGE = /^\^\d+\.\d+\.\d+$/u;
const obsoleteSkillName = ['ankhorage', 'package-structure'].join('-');

describe('package metadata', () => {
  it('publishes the canonical binaries and public exports', testPackageEntrypoints);
  it('publishes managed scripts and dependency policy', testManagedPackageMetadata);
});

function testPackageEntrypoints(): void {
  const packageJson = readPackageMetadata();
  expect(packageJson.name).toBe('@ankhorage/devtools');
  expect(packageJson.type).toBe('module');
  expect(packageJson.bin).toEqual({
    'ankhorage-apm-release': './dist/cli/bin/apm-release.js',
    'ankhorage-changeset': './dist/cli/bin/changeset.js',
    'ankhorage-ci-impact': './dist/cli/bin/ci-impact.js',
    'ankhorage-eslint': './dist/cli/bin/eslint.js',
    'ankhorage-knip': './dist/cli/bin/knip.js',
    'ankhorage-prettier': './dist/cli/bin/prettier.js',
    'ankhorage-repository': './dist/cli/bin/repository.js',
    'ankhorage-structure': './dist/cli/bin/structure.js',
  });
  expect(packageJson.exports).toEqual({
    './apm-release': {
      import: './dist/apmRelease.js',
      types: './dist/apmRelease.d.ts',
    },
    './capabilities': {
      import: './dist/capabilities/index.js',
      types: './dist/capabilities/index.d.ts',
    },
    './ci-impact': {
      import: './dist/ci-impact.js',
      types: './dist/ci-impact.d.ts',
    },
    './cli': {
      import: './dist/cli/index.js',
      types: './dist/cli/index.d.ts',
    },
    './eslint': {
      import: './dist/tools/eslint/index.js',
      types: './dist/tools/eslint/index.d.ts',
    },
    './knip': {
      import: './dist/tools/knip/index.js',
      types: './dist/tools/knip/index.d.ts',
    },
    './prettier': {
      default: './dist/tools/prettier/index.cjs',
      import: './dist/tools/prettier/index.cjs',
      require: './dist/tools/prettier/index.cjs',
    },
    './types': {
      import: './dist/types/public.js',
      types: './dist/types/public.d.ts',
    },
  });
}

function testManagedPackageMetadata(): void {
  const packageJson = readPackageMetadata();
  const { dependencies, scripts } = packageJson;
  if (!isRecord(scripts)) throw new Error('package.json scripts must be an object.');
  if (!isRecord(dependencies)) throw new Error('package.json dependencies must be an object.');

  const { build } = scripts;
  expect(build).toBeString();
  if (typeof build !== 'string') throw new Error('package.json build script must be a string.');
  expect(build).toContain('src/tools/workflows/files');
  expect(build).toContain('dist/tools/workflows/files');
  expect(build).toContain('src/tools/vscode/files');
  expect(build).toContain('dist/tools/vscode/files');
  expect(build).toContain('src/tools/skills/assets');
  expect(build).toContain('dist/tools/skills/assets');
  expect(build).toContain('src/tools/prettier/index.cjs');
  expect(build).toContain('dist/tools/prettier/index.cjs');
  expect(scripts).toMatchObject({
    'devtools:fallow:check': 'bun src/cli/bin/fallow.ts check',
    'devtools:knip:check': 'bun src/cli/bin/knip.ts check',
    'devtools:lint:check': 'bun src/cli/bin/eslint.ts check',
  });
  expect(scripts).not.toHaveProperty('knip');
  expect(scripts).not.toHaveProperty('lint');

  const repositoryRulesVersion = dependencies['@ankhorage/rules-repository'];
  expect(repositoryRulesVersion).toMatch(CARET_SEMVER_RANGE);
  expect(existsSync(new URL('../bun.lock', import.meta.url))).toBe(true);
  expect(existsSync(new URL('../package-lock.json', import.meta.url))).toBe(false);
}

describe('package release contract', () => {
  it('owns Changesets through the source runner and published dependency', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as Record<string, Record<string, unknown>>;

    expect(packageJson.scripts).toMatchObject({
      'devtools:changeset:create': 'bun src/cli/bin/changeset.ts create',
      'devtools:changeset:status': 'bun src/cli/bin/changeset.ts status',
      'devtools:changeset:version': 'bun src/cli/bin/changeset.ts version',
    });
    const changesetsRange = packageJson.dependencies['@changesets/cli'];
    expect(changesetsRange).toBeString();
    expect(changesetsRange).toMatch(CARET_SEMVER_RANGE);
    expect(packageJson.devDependencies).not.toHaveProperty('@changesets/cli');
  });

  it('ships the structure compiler as a provider runtime dependency', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as {
      readonly dependencies?: Readonly<Record<string, unknown>>;
      readonly devDependencies?: Readonly<Record<string, unknown>>;
      readonly peerDependencies?: Readonly<Record<string, unknown>>;
    };

    expect(packageJson.dependencies?.typescript).toMatch(/^~\d+\.\d+\.\d+$/u);
    expect(packageJson.devDependencies?.typescript).toBeUndefined();
    expect(packageJson.peerDependencies?.typescript).toBeUndefined();
  });

  it('ships every canonical managed asset in the source tree', () => {
    expect(existsSync(new URL('./tools/workflows/files/ci.yml', import.meta.url))).toBe(true);
    expect(existsSync(new URL('./tools/workflows/files/release.yml', import.meta.url))).toBe(true);
    expect(existsSync(new URL('./tools/vscode/files/settings.json', import.meta.url))).toBe(true);
    expect(existsSync(new URL('./tools/vscode/files/extensions.json', import.meta.url))).toBe(true);
    expect(
      existsSync(
        new URL('./tools/skills/assets/ankhorage-project-structure/SKILL.md', import.meta.url),
      ),
    ).toBe(true);
    expect(
      existsSync(new URL('./tools/skills/assets/ankhorage-coding-rules/SKILL.md', import.meta.url)),
    ).toBe(true);
    expect(
      existsSync(
        new URL(
          './tools/skills/assets/ankhorage-project-structure/references/hexagonal-architecture.md',
          import.meta.url,
        ),
      ),
    ).toBe(true);
    expect(
      existsSync(new URL('./tools/skills/assets/hexagonal-architecture/SKILL.md', import.meta.url)),
    ).toBe(false);
    expect(
      existsSync(
        new URL('./tools/skills/assets/ankhorage-coding-rules/agents/openai.yaml', import.meta.url),
      ),
    ).toBe(true);
    expectZoraDesignerAssetsToExist();
  });
});

describe('managed skill package contract', () => {
  it('packages every discovered managed-skill script as TypeScript source', () => {
    const sourceRoot = new URL('./tools/skills/assets/', import.meta.url);
    const packagedRoot = new URL('../dist/tools/skills/assets/', import.meta.url);
    const sourceScripts = collectManagedSkillScripts(sourceRoot);
    const packagedScripts = collectManagedSkillScripts(packagedRoot);

    expect(sourceScripts.length).toBeGreaterThan(0);
    expect(sourceScripts.every((path) => path.endsWith('.ts'))).toBe(true);
    expect(packagedScripts).toEqual(sourceScripts);
    for (const scriptPath of sourceScripts) {
      expect(readFileSync(new URL(scriptPath, packagedRoot), 'utf8')).toBe(
        readFileSync(new URL(scriptPath, sourceRoot), 'utf8'),
      );
    }
  });

  it('keeps the canonical project-structure skill self-contained and enforceable', () => {
    expectProjectStructureSkillContents(
      new URL('./tools/skills/assets/ankhorage-project-structure/', import.meta.url),
    );
  });

  it('keeps the canonical coding-rules skill enforceable', () => {
    expectCodingRulesSkillContents(
      new URL('./tools/skills/assets/ankhorage-coding-rules/', import.meta.url),
    );
  });

  it('keeps the synchronized project-structure skill self-contained and enforceable', () => {
    expectProjectStructureSkillContents(
      new URL('../.agents/skills/ankhorage-project-structure/', import.meta.url),
    );
  });

  it('keeps the synchronized coding-rules skill enforceable', () => {
    expectCodingRulesSkillContents(
      new URL('../.agents/skills/ankhorage-coding-rules/', import.meta.url),
    );
  });

  it('keeps bundled baseline skills byte-identical to their synchronized copies', () => {
    for (const skillName of ['ankhorage-coding-rules', 'ankhorage-project-structure']) {
      for (const path of ['SKILL.md', 'agents/openai.yaml']) {
        const source = new URL(`./tools/skills/assets/${skillName}/${path}`, import.meta.url);
        const synchronized = new URL(`../.agents/skills/${skillName}/${path}`, import.meta.url);
        expect(readFileSync(synchronized, 'utf8')).toBe(readFileSync(source, 'utf8'));
      }
    }
  });

  it('documents the canonical command surface at its generated-doc source', () => {
    const cliSource = readFileSync(new URL('./cli/index.ts', import.meta.url), 'utf8');

    expect(cliSource).toContain('ankh devtools sync');
    expect(cliSource).toContain('ankh devtools changeset');
    expect(cliSource).toContain('ankh devtools structure build');
    expect(cliSource).toContain('ankh devtools structure check');
    expect(cliSource).not.toContain('ankh dev ');
    expect(cliSource).not.toContain('`@ankhorage/dev`');
  });
});

/*** Assert that every behavior-critical ZORA designer resource is publishable. */
function expectZoraDesignerAssetsToExist(): void {
  const assetPaths = [
    './tools/skills/assets/zora-designer/SKILL.md',
    './tools/skills/assets/zora-designer/assets/audit-rubric.json',
    './tools/skills/assets/zora-designer/references/screens.md',
  ];
  for (const assetPath of assetPaths) {
    expect(existsSync(new URL(assetPath, import.meta.url))).toBe(true);
  }
}

function expectProjectStructureSkillContents(skillRoot: URL): void {
  const contents = readFileSync(new URL('SKILL.md', skillRoot), 'utf8');
  expect(contents).not.toContain('<repo-root>/.agents/skills/ankhorage-coding-rules/SKILL.md');
  expect(contents).toContain('references/hexagonal-architecture.md');
  expect(contents).not.toContain('<repo-root>/.agents/skills/hexagonal-architecture/SKILL.md');
  const reference = readFileSync(
    new URL('references/hexagonal-architecture.md', skillRoot),
    'utf8',
  );
  expect(reference).toContain('origin: ECC');
  expect(reference).toContain('## Migration Playbook');
  expect(contents).toContain('This skill applies to every Ankhorage repository');
  expect(contents).toContain('### Contracts repository profile');
  expect(contents).toContain('only portable, serializable contracts');
  expect(contents).toContain('Do not add call signatures, function-valued properties');
  expect(contents).toContain('MUST identify at least two consuming repositories');
  expect(contents).toContain('anticipated reuse alone is not sufficient');
  expect(contents).toContain('Keep non-serializable API types with their implementation-owning');
  expect(contents).toContain('stop before the remaining source-layout');
  expect(contents).toContain('## Architecture profiles and source layout');
  expect(contents).toContain('Do not impose one folder tree on every repository');
  expect(contents).toContain('simple/value/contracts library');
  expect(contents).toContain('reusable UI or design-system library');
  expect(contents).toContain('application, engine, or hybrid package');
  expect(contents).toContain('provider or platform adapter package');
  expect(contents).toContain('generated standalone application');
  expect(contents).toContain('`domain/` may stand alone');
  expect(contents).toContain('`adapters/` translate or implement');
  expect(contents).toContain('`features/` is feature-first organization');
  expect(contents).toContain('`core/` is allowed only');
  expect(contents).toContain('Dependency direction is the invariant');
  expect(contents).toContain('src/cli/');
  expect(contents).toContain('other/');
  expect(contents).toContain('exactly one exported runtime declaration');
  expect(contents).toContain('## Constant ownership');
  expect(contents).toContain('group related package metadata');
  expect(contents).toContain('ankhorage/navigator/src/constants/navigator.ts');
  expect(contents).toContain('`utils/` is the only utility directory name');
  expect(contents).toContain('**reuse before implementation** and **shared by default**');
  expect(contents).toContain('second equivalent generic implementation');
  expect(contents).toContain('Do not wait for a third copy');
  expect(contents).toContain('you MUST first inspect the');
  expect(contents).toContain('`isRecord` from `@ankhorage/utility/object`');
  expect(contents).not.toContain(obsoleteSkillName);
  const profiles = readFileSync(new URL('references/architecture-profiles.md', skillRoot), 'utf8');
  const invariants = readFileSync(new URL('references/hexagonal-invariants.md', skillRoot), 'utf8');
  expect(profiles).toContain('## Combination rules');
  expect(profiles).toContain('Doctor should validate these combinations');
  expect(invariants).toContain('The canonical rule is isolation of inner policy');
  expect(invariants).toContain('Dependency Rule');
}

function expectCodingRulesSkillContents(skillRoot: URL): void {
  const contents = readFileSync(new URL('SKILL.md', skillRoot), 'utf8');
  expect(contents).toContain('Use functional programming by default');
  expect(contents).toContain('declare bindings with `const`, not `let`');
  expect(contents).toContain('use immutable data and updates');
  expect(contents).toContain('Keep side effects');
  expect(contents).toContain('explicit and at system boundaries');
  expect(contents).toContain(
    'Mutation or reassignment is allowed only for a clearly\n  justified boundary or demonstrated performance-critical path',
  );
}

/*** Discover script assets from the managed tree without freezing their names or count. */
function collectManagedSkillScripts(root: URL, directory = root): string[] {
  const scripts: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryUrl = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory);
    if (entry.isDirectory()) {
      scripts.push(...collectManagedSkillScripts(root, entryUrl));
    } else if (entry.isFile() && directory.pathname.split('/').includes('scripts')) {
      scripts.push(decodeURIComponent(entryUrl.pathname.slice(root.pathname.length)));
    }
  }
  return scripts.sort();
}

function readPackageMetadata(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  if (!isRecord(parsed)) throw new Error('package.json must contain a JSON object.');
  return parsed;
}

/*** Narrow unknown JSON data to a non-array record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
