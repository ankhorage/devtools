import { afterEach, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';

import { createPackedCapabilityFixtureAsync } from './createPackedCapabilityFixtureAsync.test.js';

import { workflowManagedFiles } from './index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

test('managed release verifies the exact npm artifact before finalization', async () => {
  const releaseDefinition = workflowManagedFiles.find(
    ({ relativePath }) => relativePath === '.github/workflows/release.yml',
  );
  if (releaseDefinition?.render === undefined) {
    throw new Error('Missing managed release workflow renderer.');
  }

  const release = await releaseDefinition.render('.');
  expectReleaseOrdering(release);
  expectPackedRuntimeVerification(release);
});

/*** Assert release ordering and exact release-commit finalization. */
function expectReleaseOrdering(release: string): void {
  const candidatePreparationIndex = release.indexOf(
    '      - name: Prepare versioned release candidate',
  );
  const packedVerificationIndex = release.indexOf('      - name: Verify standalone packed install');
  const candidateCommitIndex = release.indexOf('      - name: Commit verified release candidate');
  const publishIndex = release.indexOf('      - name: Publish unpublished packages');
  const verificationJobIndex = release.indexOf('  verify-publication:');
  const finalizationJobIndex = release.indexOf('  finalize:');

  expect(candidatePreparationIndex).toBeGreaterThanOrEqual(0);
  expect(packedVerificationIndex).toBeGreaterThan(candidatePreparationIndex);
  expect(candidateCommitIndex).toBeGreaterThan(packedVerificationIndex);
  expect(publishIndex).toBeGreaterThan(candidateCommitIndex);
  const candidatePreparation = release.slice(candidatePreparationIndex, packedVerificationIndex);
  const candidateCommit = release.slice(candidateCommitIndex, publishIndex);
  const integrityIndex = release.indexOf(
    '      - name: Enforce release candidate managed skill integrity',
  );
  expect(integrityIndex).toBeGreaterThan(packedVerificationIndex);
  expect(integrityIndex).toBeLessThan(candidateCommitIndex);
  expect(release.slice(integrityIndex, candidateCommitIndex)).toContain(
    'bun ./node_modules/.bin/ankhorage-repository skills status .',
  );
  expect(candidatePreparation).toContain('bun run devtools:changeset:version');
  expect(candidatePreparation).not.toContain('git commit');
  expect(candidatePreparation).not.toContain('git push');
  expect(candidateCommit).toContain('git commit -m "chore(release): version packages [skip ci]"');
  expect(candidateCommit).toContain('git push origin HEAD:main');
  expect(verificationJobIndex).toBeGreaterThan(publishIndex);
  expect(finalizationJobIndex).toBeGreaterThan(verificationJobIndex);
  expect(release).toContain('needs: release');
  expect(release).toContain("if: needs.release.outputs.versioned == 'true'");
  expect(release).toContain("needs.verify-publication.result == 'success'");
  expect(release).toContain('ref: ${{ needs.release.outputs.release_sha }}');
  expect(release).toContain('release_sha: ${{ steps.commit-release.outputs.release_sha }}');
  expect(release).toContain('echo "release_sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"');
  expect(release).toContain('git tag "$tag" "$RELEASE_SHA"');
  expect(release).toContain('git push origin HEAD:main');
  expect(release).not.toContain('git rebase origin/main');
  expectRepositoryCapabilityMaterialization(release);
  expectReleaseMonotonicity(release);
  expect(release).toContain(
    'gh release create "$tag" --repo "$GITHUB_REPOSITORY" --generate-notes --target "$RELEASE_SHA"',
  );
}

/*** Assert release versioning is anchored to the highest npm publication. */
function expectReleaseMonotonicity(release: string): void {
  expect(release).toContain('Verify npm release baseline');
  expect(release).toContain('npm view "$package_name" versions --json > "$registry_evidence"');
  expect(release).toContain('highest_published_version');
  expect(release).toContain(
    'Restore main to the published baseline before applying pending Changesets.',
  );
  expect(release).toContain('must be strictly greater than published npm version');
  expect(release.indexOf('Verify npm release baseline')).toBeLessThan(
    release.indexOf('bun run devtools:changeset:version'),
  );
}

/*** Assert release materialization uses the frozen-install repository command. */
function expectRepositoryCapabilityMaterialization(release: string): void {
  expect(release).toContain('Synchronize package capability metadata');
  expect(release)
    .toContain(`if node -e "const p=require('./package.json'); process.exit(p.name === '@ankhorage/devtools' ? 0 : 1)"; then
              bun ./dist/cli/bin/repository.js package sync . --skip-dependencies
              bun ./dist/cli/bin/repository.js package status .
            else
              bun ./node_modules/.bin/ankhorage-repository package sync . --skip-dependencies
              bun ./node_modules/.bin/ankhorage-repository package status .
            fi`);
}

/*** Assert the clean packed consumer loads every declared runtime boundary before publication. */
function expectPackedRuntimeVerification(release: string): void {
  expectOwnerPackedConsumerValidation(release);
  expect(release).toContain('Verify standalone packed install');
  expect(release).toContain('npm pack --ignore-scripts --pack-destination "$pack_dir"');
  expect(release).toContain(
    'PACKAGE_NAME="$package_name" PLATFORM_TOOLCHAIN_DEPENDENCIES="$platform_toolchain_dependencies" node - <<\'NODE\' > runtime-entrypoints.txt',
  );
  expectPackedRuntimeLoaderSelection(release);
  expect(release).toContain('if (exportsMap === undefined)');
  expect(release).toContain("!Object.keys(exportsMap).some((key) => key.startsWith('.'))");
  expect(release).toContain('records.push(`${loader}|${specifier}`);');
  expect(release).toContain(
    "process.stdout.write(output.length === 0 ? '' : `${output.join('\\n')}\\n`);",
  );
  expect(release).toContain("while IFS='|' read -r loader specifier; do");
  expect(release).toContain(
    'Packed package.json ankh.capabilities must exactly match the public CAPABILITIES catalog.',
  );
  expectCapabilityParityVerification(release);
  expect(release).toContain("!Object.hasOwn(manifest.ankh, 'capabilities')");
  expect(release).toContain('await import(`${name}/capabilities`)');
  expect(release).toContain(
    'PACKAGE_SPECIFIER="$specifier" bun -e \'await import(process.env.PACKAGE_SPECIFIER)\'',
  );
  expectReactNativePlatformFallback(release);
  expect(release).toContain(
    'PACKAGE_SPECIFIER="$specifier" node -e \'require(process.env.PACKAGE_SPECIFIER)\'',
  );
  expect(release).toContain('PACKAGE_NAME="$package_name" node - <<\'NODE\' > binary-paths.txt');
  expect(release).toContain(
    "process.stdout.write(paths.length === 0 ? '' : `${paths.join('\\n')}\\n`);",
  );
  expect(release).toContain('bun build "$binary_path" --target=bun --outdir "$binary_build_dir"');
  expect(release).toContain('timeout 5s bun "$binary_path"');
  expect(release).toContain('Packed binary runtime dependency missing');
  expect(release).not.toContain('pathToFileURL(process.env.BINARY_PATH)');
  expect(release).not.toContain('--help');
}

/*** Assert that each declared runtime condition uses the matching consumer. */
function expectPackedRuntimeLoaderSelection(release: string): void {
  expect(release).toContain(
    "const importConditions = new Set(['bun', 'default', 'import', 'node']);",
  );
  expect(release).toContain("const requireConditions = new Set(['require']);");
  expect(release).toContain("const reactNativeConditions = new Set(['react-native']);");
  expect(release).toContain("const platformConditions = new Set(['browser', 'react-native']);");
  expect(release).toContain("const explicitServerConditions = new Set(['bun', 'node']);");
  expect(release).toContain('const isPlatformOnlyRuntimeTarget = (target) =>');
  expect(release).toContain('const isReactNativePlatformOnlyRuntimeTarget = (target) =>');
  expect(release).toContain('const hasPlatformToolchain =');
  expect(release).toContain("if (hasPlatformToolchain) return ['react-native'];");
  expect(release).toContain("return supportsLoader(target, importConditions) ? ['import'] : [];");
  expect(release).toContain('if (isPlatformOnlyRuntimeTarget(target)) return [];');
  expect(release).toContain("['import', importConditions],");
  expect(release).toContain("['require', requireConditions],");
}

/*** Assert UI-capable packages run their declared consumer proof before standalone validation. */
function expectOwnerPackedConsumerValidation(release: string): void {
  expectDeclaredPlaywrightChromiumInstallation(release);
  expect(release).toContain('Validate owner-defined packed consumer');
  expect(release).toContain("p.scripts?.['test:packed-consumer']");
  expect(release).toContain('bun run test:packed-consumer');
  expect(release.indexOf('Validate owner-defined packed consumer')).toBeLessThan(
    release.indexOf('Verify standalone packed install'),
  );
}

/*** Assert declared Playwright Core consumers install their lockfile-matched Chromium before tests. */
function expectDeclaredPlaywrightChromiumInstallation(release: string): void {
  const dependencyInstallationIndex = release.indexOf('      - name: Install dependencies');
  const chromiumInstallationIndex = release.indexOf(
    '      - name: Install declared Playwright Chromium',
  );
  const packedConsumerValidationIndex = release.indexOf(
    '      - name: Validate owner-defined packed consumer',
  );

  expect(chromiumInstallationIndex).toBeGreaterThan(dependencyInstallationIndex);
  expect(chromiumInstallationIndex).toBeLessThan(packedConsumerValidationIndex);
  expect(release).toContain(
    "const sections=['dependencies','devDependencies','optionalDependencies'];",
  );
  expect(release).toContain("p[section]?.['playwright-core']");
  expect(release).toContain("require.resolve('playwright-core/package.json')");
  expect(release).toContain('bun "$playwright_cli" install chromium');
  expect(release).not.toContain('bun ./node_modules/.bin/playwright-core install chromium');
  expect(release).toContain(
    'No Playwright Core dependency declared; skipping Chromium installation.',
  );
}

/*** Assert React Native Flow parse failures are compiled with Expo rather than ignored. */
function expectReactNativePlatformFallback(release: string): void {
  expect(release).toContain('runtime_log="$(mktemp "${RUNNER_TEMP}/standalone-runtime.XXXXXX")"');
  expect(release).toContain(
    'root_runtime_log="$(mktemp "${RUNNER_TEMP}/standalone-optional-runtime.XXXXXX")"',
  );
  expect(release).toContain('grep -Fq \'react-native/index.js\' "$runtime_log"');
  expect(release).toContain('grep -Fq \'react-native/index.js\' "$root_runtime_log"');
  expect(release).toContain('grep -Fq \'Unexpected typeof\' "$runtime_log"');
  expect(release).toContain('grep -Fq \'Unexpected typeof\' "$root_runtime_log"');
  expect(release).toContain('verify_react_native_export()');
  expect(release).toContain('"$platform_dir/node_modules/.bin/expo" export --platform ios');
  expect(release).toContain("join(appDir, 'package.json')");
  expect(release).toContain("main: './App.tsx'");
  expect(release)
    .toContain(`APP_DIR="$platform_dir" SPECIFIERS_FILE="$specifiers_file" PLATFORM_TOOLCHAIN_DEPENDENCIES="$platform_toolchain_dependencies" node - <<'NODE'
          const { readFileSync, writeFileSync } = require('node:fs');`);
  expect(release).toContain(
    '(specifier, index) => `import * as entrypoint${index} from ${JSON.stringify(specifier)};`,',
  );
  expect(release).toContain('Packed runtime export failed::$specifier could not load with Bun.');
  expect(release).toContain(
    'Packed optional-isolation root export failed::$root_runtime_specifier could not load with Bun.',
  );
  expect(release).toContain('Packed $3React Native export failed::Could not compile with Metro:');
}
/*** Assert capability parity uses the release validator instead of a package dependency. */
function expectCapabilityParityVerification(release: string): void {
  expect(release).toContain('capability_module_path=');
  expect(release).toContain(
    "createRequire(import.meta.resolve('@ankhorage/devtools/cli')).resolve('@ankhorage/capability')",
  );
  expect(release).toContain('CAPABILITY_MODULE_PATH="$capability_module_path"');
  expect(release).toContain('const capabilityPath = process.env.CAPABILITY_MODULE_PATH;');
  expect(release).not.toContain("require.resolve('@ankhorage/capability')");
}

test('managed release resolves the nested Devtools validator and rejects packed catalog drift', async () => {
  const release = await renderReleaseWorkflowAsync();
  const probe = extractCapabilityParityProbe(release);
  const resolution = extractCapabilityValidatorResolution(release);
  const matchingFixture = await createPackedFixtureAsync({ drifted: false });
  const matchingResult = await runCapabilityParityWorkflowAsync(matchingFixture, resolution, probe);

  expect(matchingResult.exitCode).toBe(0);
  expect(matchingResult.stderr).not.toContain('ERR_AMBIGUOUS_MODULE_SYNTAX');

  const driftedResult = await runCapabilityParityWorkflowAsync(
    await createPackedFixtureAsync({ drifted: true }),
    resolution,
    probe,
  );

  expect(driftedResult.exitCode).not.toBe(0);
  expect(driftedResult.stderr).toContain(
    'Packed package.json ankh.capabilities must exactly match the public CAPABILITIES catalog.',
  );
  expect(driftedResult.stderr).not.toContain('ERR_AMBIGUOUS_MODULE_SYNTAX');
});

test('managed release fails closed when the Devtools validator boundary is unavailable', async () => {
  const release = await renderReleaseWorkflowAsync();
  const probe = extractCapabilityParityProbe(release);
  const resolution = extractCapabilityValidatorResolution(release);

  for (const validator of ['missing-devtools', 'missing-capability'] as const) {
    const result = await runCapabilityParityWorkflowAsync(
      await createPackedFixtureAsync({ drifted: false, validator }),
      resolution,
      probe,
    );

    expect(result.exitCode).not.toBe(0);
  }
});

/*** Render the managed release workflow used as the executable probe source. */
async function renderReleaseWorkflowAsync(): Promise<string> {
  const releaseDefinition = workflowManagedFiles.find(
    ({ relativePath }) => relativePath === '.github/workflows/release.yml',
  );
  if (releaseDefinition?.render === undefined) {
    throw new Error('Missing managed release workflow renderer.');
  }
  return releaseDefinition.render('.');
}

/*** Extract the ESM capability-parity heredoc from the rendered release workflow. */
function extractCapabilityParityProbe(release: string): string {
  const match =
    /PACKAGE_NAME="\$package_name" CAPABILITY_MODULE_PATH="\$capability_module_path" node --input-type=module - <<'NODE'\n(?<probe>[\s\S]*?)\n {10}NODE/u.exec(
      release,
    );
  if (match?.groups?.probe === undefined) {
    throw new Error('Missing packed capability parity probe.');
  }
  return match.groups.probe;
}

/*** Extract the exact workflow assignment that resolves the Devtools-owned validator. */
function extractCapabilityValidatorResolution(release: string): string {
  const match =
    /(?<resolution>capability_module_path="\$\(node --input-type=module -e ".+"\)")/u.exec(release);
  if (match?.groups?.resolution === undefined) {
    throw new Error('Missing Devtools capability validator resolution.');
  }
  return match.groups.resolution;
}

/*** Create and register a temporary packed fixture for automatic cleanup. */
async function createPackedFixtureAsync(input: {
  readonly drifted: boolean;
  readonly validator?: 'available' | 'missing-capability' | 'missing-devtools';
}): Promise<{ readonly directory: string }> {
  const fixture = await createPackedCapabilityFixtureAsync(input);
  temporaryDirectories.push(fixture.directory);
  return fixture;
}

/*** Execute the rendered workflow resolution and parity probe inside the packed consumer fixture. */
async function runCapabilityParityWorkflowAsync(
  fixture: { readonly directory: string },
  resolution: string,
  probe: string,
): Promise<{ readonly exitCode: number; readonly stderr: string }> {
  const script = `set -eu
${resolution}
PACKAGE_NAME='@example/packed' CAPABILITY_MODULE_PATH="$capability_module_path" node --input-type=module - <<'NODE'
${probe}
NODE`;
  const subprocess = Bun.spawn(['sh', '-c', script], {
    cwd: fixture.directory,
    env: process.env,
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [exitCode, stderr] = await Promise.all([
    subprocess.exited,
    new Response(subprocess.stderr).text(),
  ]);
  return { exitCode, stderr };
}
