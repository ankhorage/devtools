import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = await readFile(new URL('./files/release.yml', import.meta.url), 'utf8');
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

test('compiles every collected entrypoint with one install sequence and one Metro run', async () => {
  const result = await runRenderedVerificationAsync({});

  expect(result.exitCode).toBe(0);
  expect(result.log).toEqual([
    'bun <install> <--ignore-scripts>',
    'bun <add> <@expo/metro-runtime@~1.0.0> <--ignore-scripts>',
    'bun <add> <./packed.tgz> <--ignore-scripts>',
    'bun <add> <--ignore-scripts> <optional-a@19.2.3 || 19.3.0> <optional-b@>=1 <2>',
    'expo export',
  ]);
  expect(result.app).toBe(
    [
      'import * as entrypoint0 from "@example/packed";',
      'import * as entrypoint1 from "@example/packed/a";',
      'import * as entrypoint2 from "@example/packed/b";',
      'export const entrypoints = [entrypoint0, entrypoint1, entrypoint2];',
      '',
    ].join('\n'),
  );
});

test('fails with every compiled specifier when the aggregated bundle fails', async () => {
  const failedBundle = await runRenderedVerificationAsync({ failingCommand: 'expo' });
  expect(failedBundle.exitCode).not.toBe(0);
  expect(failedBundle.stdout).toContain(
    'Could not compile with Metro: @example/packed @example/packed/a @example/packed/b',
  );
});

for (const failingPrerequisite of ['install', 'add', 'metadata'] as const) {
  test(`fails before Metro when ${failingPrerequisite} platform setup fails`, async () => {
    const result = await runRenderedVerificationAsync({ failingPrerequisite });

    expect(result.exitCode).not.toBe(0);
    expect(result.log).not.toContain('expo export');
  });
}

test('skips the platform host when no React Native entrypoint was collected', async () => {
  const result = await runRenderedVerificationAsync({ specifiers: [] });

  expect(result.exitCode).toBe(0);
  expect(result.log).toEqual([]);
});

test('keeps one aggregated verification for each independent isolation scope', () => {
  const invocations = workflow
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('verify_react_native_exports_or_fail "$'));

  expect(invocations).toEqual([
    `verify_react_native_exports_or_fail "$optional_install_dir" "$root_react_native_specifiers" 'optional-isolation '`,
    `verify_react_native_exports_or_fail "$install_dir" "$react_native_specifiers" ''`,
  ]);
});

/*** Run the managed platform verification functions against recording Bun and Expo stubs. */
async function runRenderedVerificationAsync(input: {
  readonly failingCommand?: string;
  readonly failingPrerequisite?: 'add' | 'install' | 'metadata';
  readonly specifiers?: readonly string[];
}): Promise<{
  readonly app: string;
  readonly exitCode: number;
  readonly log: readonly string[];
  readonly stdout: string;
}> {
  const directory = await mkdtemp(join(tmpdir(), 'release-react-native-aggregation-'));
  temporaryDirectories.push(directory);
  const specifiers = input.specifiers ?? [
    '@example/packed',
    '@example/packed/a',
    '@example/packed/b',
  ];
  await mkdir(join(directory, 'bin'));
  await writeFile(
    join(directory, 'specifiers.txt'),
    specifiers.map((name) => `${name}\n`).join(''),
  );
  await writeFile(join(directory, 'bin', 'bun'), BUN_STUB);
  await chmod(join(directory, 'bin', 'bun'), 0o755);
  const child = Bun.spawn(['bash', '-c', renderVerificationScript()], {
    cwd: directory,
    env: {
      ...process.env,
      artifact: './packed.tgz',
      consumer_dir: directory,
      FAILING_COMMAND: input.failingCommand ?? '',
      FAILING_PREREQUISITE: input.failingPrerequisite ?? '',
      package_name: '@example/packed',
      PATH: `${join(directory, 'bin')}:${process.env.PATH ?? ''}`,
      platform_toolchain_dependencies: '{"expo":"~1.0.0","react":"1.0.0","react-native":"1.0.0"}',
      RUNNER_TEMP: directory,
      STUB_LOG: join(directory, 'log.txt'),
    },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [exitCode, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  return {
    app: await readOptionalAsync(join(directory, 'app.txt')),
    exitCode,
    log: (await readOptionalAsync(join(directory, 'log.txt'))).split('\n').filter(Boolean),
    stdout,
  };
}

/*** Extract the managed verification functions and invoke them for the collected specifiers. */
function renderVerificationScript(): string {
  const start = workflow.indexOf('            verify_react_native_export() {');
  const end = workflow.indexOf('            root_runtime_entrypoints=', start);
  if (start < 0 || end < 0) throw new Error('Missing managed platform verification functions.');
  return `set -eu
${workflow.slice(start, end).replaceAll(/^ {10}/gmu, '')}
verify_react_native_exports_or_fail "$consumer_dir" "$consumer_dir/specifiers.txt" ''
`;
}

/*** Read a stub output file that is absent when the stub never ran. */
async function readOptionalAsync(path: string): Promise<string> {
  const file = Bun.file(path);
  return (await file.exists()) ? await file.text() : '';
}

const BUN_STUB = `#!/usr/bin/env bash
set -eu
{ printf 'bun'; printf ' <%s>' "$@"; printf '\\n'; } >> "$STUB_LOG"
for argument in "$@"; do
  if [ "$argument" = "$FAILING_COMMAND" ]; then exit 1; fi
done
if [ "$1" = "$FAILING_PREREQUISITE" ]; then exit 1; fi
if [ "$1" != install ]; then exit 0; fi
mkdir -p node_modules/.bin node_modules/expo node_modules/react node_modules/react-native
mkdir -p node_modules/@expo/metro-runtime node_modules/@example/packed
printf '{"version":"1.0.0","peerDependencies":{"@expo/metro-runtime":"*"}}' > node_modules/expo/package.json
[ "$FAILING_PREREQUISITE" = metadata ] || printf '{"@expo/metro-runtime":"~1.0.0"}' > node_modules/expo/bundledNativeModules.json
for name in react react-native @expo/metro-runtime; do
  printf '{"version":"1.0.0"}' > "node_modules/$name/package.json"
done
printf '{"peerDependencies":{"optional-b":">=1 <2","optional-a":"19.2.3 || 19.3.0"},"peerDependenciesMeta":{"optional-a":{"optional":true},"optional-b":{"optional":true}}}' > node_modules/@example/packed/package.json
cp App.tsx ../app.txt
cat > node_modules/.bin/expo <<'EXPO'
#!/usr/bin/env bash
echo 'expo export' >> "$STUB_LOG"
[ "$FAILING_COMMAND" != expo ]
EXPO
chmod +x node_modules/.bin/expo
`;
