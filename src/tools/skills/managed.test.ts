import { afterEach, describe, expect, it, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readCurrentDevtoolsVersion } from '../package/index.js';

import { inspectManagedSkills, syncManagedSkills } from './managed.js';

const devtoolsVersion = readCurrentDevtoolsVersion();
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

describe('managed repository skill synchronization', () => {
  it('replaces the canonical skill exactly and preserves unrelated skills', async () => {
    const target = await createTarget();
    const codingRulesSkill = join(target, '.agents/skills/ankhorage-coding-rules');
    const projectStructureSkill = join(target, '.agents/skills/ankhorage-project-structure');
    const customSkill = join(target, '.agents/skills/custom-skill');
    await mkdir(codingRulesSkill, { recursive: true });
    await mkdir(projectStructureSkill, { recursive: true });
    await mkdir(customSkill, { recursive: true });
    await writeFile(join(codingRulesSkill, 'SKILL.md'), 'old coding rules\n');
    await writeFile(join(projectStructureSkill, 'SKILL.md'), 'old project structure\n');
    await writeFile(join(codingRulesSkill, 'stale.txt'), 'remove me\n');
    await writeFile(join(projectStructureSkill, 'stale.txt'), 'remove me too\n');
    await writeFile(join(customSkill, 'SKILL.md'), 'keep me\n');

    const results = await syncManagedSkills(target, devtoolsVersion, { dryRun: false });
    expect(results).toContainEqual({
      action: 'removed',
      relativePath: '.agents/skills/ankhorage-coding-rules/stale.txt',
    });
    expect(results).toContainEqual({
      action: 'removed',
      relativePath: '.agents/skills/ankhorage-project-structure/stale.txt',
    });
    expect(await readFile(join(customSkill, 'SKILL.md'), 'utf8')).toBe('keep me\n');
    expect(await Bun.file(join(codingRulesSkill, 'stale.txt')).exists()).toBe(false);
    expect(await Bun.file(join(projectStructureSkill, 'stale.txt')).exists()).toBe(false);
    expect(await readFile(join(codingRulesSkill, 'SKILL.md'), 'utf8')).toContain(
      'name: ankhorage-coding-rules',
    );
    expect(await readFile(join(codingRulesSkill, 'agents/openai.yaml'), 'utf8')).toContain(
      'allow_implicit_invocation: true',
    );
    const projectStructureContents = await readFile(
      join(projectStructureSkill, 'SKILL.md'),
      'utf8',
    );
    expect(projectStructureContents).toContain('name: ankhorage-project-structure');
    expect(projectStructureContents).toContain(
      'Implementation-owning Ankhorage packages are feature-first',
    );
    expect(projectStructureContents).toContain('src/features/<feature>/');
    expect(projectStructureContents).toContain('Every public Ankh command');
    expect(projectStructureContents).toContain('src/cli/commands/config/validate.ts');
    expect(projectStructureContents).not.toContain('A package may start flat.');
    expect(
      await readFile(join(projectStructureSkill, 'references/hexagonal-architecture.md'), 'utf8'),
    ).toContain('origin: ECC');
  });
});

describe('managed legacy skill retirement', () => {
  it('retires prior managed Hexagonal files without removing unowned files', async () => {
    const target = await createTarget();
    const legacyRoot = join(target, '.agents/skills/hexagonal-architecture');
    await mkdir(join(legacyRoot, 'agents'), { recursive: true });
    await writeFile(join(legacyRoot, 'SKILL.md'), 'old vendor skill\n');
    await writeFile(join(legacyRoot, 'agents/openai.yaml'), 'old vendor configuration\n');
    await writeFile(join(legacyRoot, 'local.txt'), 'unowned file\n');
    const oldFiles = {
      '.agents/skills/hexagonal-architecture/agents/openai.yaml': `sha256:${'0'.repeat(64)}`,
      '.agents/skills/hexagonal-architecture/SKILL.md': `sha256:${'0'.repeat(64)}`,
    };
    const previousManifest = {
      schemaVersion: 1,
      skills: { 'hexagonal-architecture': { files: oldFiles } },
      sourceDevtoolsVersion: 'previous',
    };
    await writeFile(
      join(target, '.agents/.devtools-manifest.json'),
      `${JSON.stringify(previousManifest, null, 2)}\n`,
    );

    const results = await syncManagedSkills(target, devtoolsVersion, { dryRun: false });
    expect(results).toContainEqual({
      action: 'removed',
      relativePath: '.agents/skills/hexagonal-architecture/SKILL.md',
    });
    expect(results).toContainEqual({
      action: 'removed',
      relativePath: '.agents/skills/hexagonal-architecture/agents/openai.yaml',
    });
    expect(await Bun.file(join(legacyRoot, 'local.txt')).exists()).toBe(true);
    const referencePath = join(
      target,
      '.agents/skills/ankhorage-project-structure/references/hexagonal-architecture.md',
    );
    expect(await Bun.file(referencePath).exists()).toBe(true);
  });
});

describe('managed repository skill ownership', () => {
  it('encodes feature-first implementation ownership and command-path ownership', async () => {
    const canonicalRoot = join(import.meta.dir, 'assets/ankhorage-project-structure');
    const skill = await readFile(join(canonicalRoot, 'SKILL.md'), 'utf8');
    const profiles = await readFile(
      join(canonicalRoot, 'references/architecture-profiles.md'),
      'utf8',
    );

    expect(skill).toContain('Implementation-owning Ankhorage packages are feature-first');
    expect(skill).toContain('src/features/<feature>/');
    expect(skill).toContain('src/cli/commands/config/validate.ts');
    expect(skill).toContain('`@ankhorage/zora` is the sole first-party consumer');
    expect(skill).toContain('must not import Surface, including a Surface subpath');
    expect(skill).toMatch(/Surface is a transitive dependency of\s+applications through ZORA/u);
    expect(skill).not.toContain('A package may start flat.');
    expect(profiles).toContain('Runtime-owning libraries are still feature-first');
    expect(profiles).toContain('src/features/<feature>/');
    expect(profiles).not.toContain('<domain-or-topic>/');
    expect(profiles).toContain('These packages are feature-first');
    expect(profiles).not.toContain('Domain-first and feature-first organization are both valid');
    expect(profiles).toContain('Command-centric tooling remains feature-first');
  });

  it('distributes every canonical structure-skill file byte-for-byte', async () => {
    const target = await createTarget();
    const canonicalRoot = join(import.meta.dir, 'assets/ankhorage-project-structure');
    const targetRoot = join(target, '.agents/skills/ankhorage-project-structure');
    const files = await collectRelativeFiles(canonicalRoot);

    await syncManagedSkills(target, devtoolsVersion, { dryRun: false });

    expect(await collectRelativeFiles(targetRoot)).toEqual(files);
    for (const file of files) {
      expect(await readFile(join(targetRoot, file), 'utf8')).toBe(
        await readFile(join(canonicalRoot, file), 'utf8'),
      );
    }
  });

  it('records hashes, supports dry-run, and becomes idempotent', async () => {
    const target = await createTarget();
    const dryRunResults = await syncManagedSkills(target, devtoolsVersion, { dryRun: true });
    expect(dryRunResults.every((result) => result.action === 'would-create')).toBe(true);
    expect(await Bun.file(join(target, '.agents')).exists()).toBe(false);

    await syncManagedSkills(target, devtoolsVersion, { dryRun: false });
    const manifest = JSON.parse(
      await readFile(join(target, '.agents/.devtools-manifest.json'), 'utf8'),
    ) as {
      schemaVersion: number;
      skills: Record<string, { files: Record<string, string> }>;
      sourceDevtoolsVersion: string;
    };
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.sourceDevtoolsVersion).toBe(devtoolsVersion);
    expect(Object.keys(manifest.skills)).toEqual([
      'ankhorage-coding-rules',
      'ankhorage-project-structure',
    ]);
    for (const skill of Object.values(manifest.skills)) {
      expect(Object.values(skill.files).every((hash) => /^sha256:[a-f0-9]{64}$/u.test(hash))).toBe(
        true,
      );
    }
    expect(
      (await inspectManagedSkills(target, devtoolsVersion)).every(
        (status) => status.state === 'current',
      ),
    ).toBe(true);
    expect(
      (await syncManagedSkills(target, devtoolsVersion, { dryRun: false })).every(
        (result) => result.action === 'unchanged',
      ),
    ).toBe(true);
  });
});

test('references the official Expo skill without authorizing a ZORA runtime migration', async () => {
  const skill = await readFile(
    join(import.meta.dir, 'assets/ankhorage-project-structure/SKILL.md'),
    'utf8',
  );

  expect(skill).toContain('official Expo `expo-native-ui` skill');
  expect(skill).toContain(
    'https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-native-ui',
  );
  expect(skill).toContain('not an authorization to migrate ZORA components to `@expo/ui`');
});

describe('managed retired skill ownership', () => {
  it('removes manifest-owned zora-designer files while preserving unowned external skills', async () => {
    const target = await createTarget();
    const skillRoot = join(target, '.agents/skills/zora-designer');
    const externalSkill = join(target, '.agents/skills/expo-native-ui');
    const ownedFiles = {
      '.agents/skills/zora-designer/SKILL.md': `sha256:${'0'.repeat(64)}`,
      '.agents/skills/zora-designer/agents/openai.yaml': `sha256:${'1'.repeat(64)}`,
    };
    await mkdir(join(skillRoot, 'agents'), { recursive: true });
    await mkdir(externalSkill, { recursive: true });
    await writeFile(join(skillRoot, 'SKILL.md'), 'retired Devtools skill\n');
    await writeFile(join(skillRoot, 'agents/openai.yaml'), 'retired Devtools configuration\n');
    await writeFile(join(skillRoot, 'external-note.md'), 'keep me\n');
    await writeFile(join(externalSkill, 'SKILL.md'), 'official external skill\n');
    await writeFile(
      join(target, '.agents/.devtools-manifest.json'),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          skills: { 'zora-designer': { files: ownedFiles } },
          sourceDevtoolsVersion: 'previous',
        },
        null,
        2,
      )}\n`,
    );

    const dryRunResults = await syncManagedSkills(target, devtoolsVersion, { dryRun: true });
    expect(dryRunResults).toContainEqual({
      action: 'would-remove',
      relativePath: '.agents/skills/zora-designer/SKILL.md',
    });
    expect(await Bun.file(join(skillRoot, 'SKILL.md')).exists()).toBe(true);

    const results = await syncManagedSkills(target, devtoolsVersion, { dryRun: false });
    expect(results).toContainEqual({
      action: 'removed',
      relativePath: '.agents/skills/zora-designer/SKILL.md',
    });
    expect(await Bun.file(join(skillRoot, 'agents/openai.yaml')).exists()).toBe(false);
    expect(await readFile(join(skillRoot, 'external-note.md'), 'utf8')).toBe('keep me\n');
    expect(await readFile(join(externalSkill, 'SKILL.md'), 'utf8')).toBe(
      'official external skill\n',
    );
    const manifest = JSON.parse(
      await readFile(join(target, '.agents/.devtools-manifest.json'), 'utf8'),
    ) as { skills: Record<string, unknown> };
    expect(manifest.skills).not.toHaveProperty('zora-designer');
  });
});

describe('managed repository skill safety', () => {
  it('rejects unsafe ownership manifests', async () => {
    const unsafeTarget = await createTarget();
    await mkdir(join(unsafeTarget, '.agents'), { recursive: true });
    await writeFile(
      join(unsafeTarget, '.agents/.devtools-manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        skills: { removed: { files: { '../outside': `sha256:${'0'.repeat(64)}` } } },
        sourceDevtoolsVersion: devtoolsVersion,
      }),
    );
    await expectFailure(unsafeTarget, 'Unsafe managed path');
  });

  it('rejects symbolic-link targets', async () => {
    const linkedTarget = await createTarget();
    const outside = await mkdtemp('/tmp/devtools-skills-outside-');
    temporaryDirectories.push(outside);
    await mkdir(join(linkedTarget, '.agents'), { recursive: true });
    await symlink(outside, join(linkedTarget, '.agents/skills'));
    await expectFailure(linkedTarget, 'must not contain symbolic links');
  });
});

async function expectFailure(target: string, message: string): Promise<void> {
  try {
    await inspectManagedSkills(target, devtoolsVersion);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(message);
    return;
  }
  throw new Error(`Expected managed skill inspection to fail with: ${message}`);
}

async function createTarget(): Promise<string> {
  const target = await mkdtemp('/tmp/devtools-skills-');
  temporaryDirectories.push(target);
  return target;
}

/*** Recursively discover canonical files without freezing their names or count. */
async function collectRelativeFiles(directory: string, prefix = ''): Promise<string[]> {
  const paths: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relativePath = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      paths.push(...(await collectRelativeFiles(join(directory, entry.name), relativePath)));
    } else if (entry.isFile()) {
      paths.push(relativePath);
    }
  }
  return paths.sort();
}
