Shared development tools and repository standards for Ankhorage TypeScript projects.

## What it owns

`@ankhorage/rules-repository`, `@ankhorage/rules-architecture`, and `@ankhorage/rules-documentation` own canonical Ankhorage rules. `@ankhorage/devtools` is the execution and synchronization layer for these repository concerns:

```text
src/
├── cli/
├── policy/
└── tools/
    ├── agents/
    ├── skills/
    ├── eslint/
    ├── prettier/
    ├── knip/
    ├── package/
    ├── workflows/
    └── vscode/
```

- `policy`: repository-rule application/rendering adapters that consume `@ankhorage/rules-repository`
- `changesets`: package-resolved Changesets execution using centrally defined commands
- `agents`: canonical repository `AGENTS.md` rendered from stable package identity
- `skills`: immutable Ankhorage-owned repository skills under `.agents/skills/`
- `eslint`: shared flat ESLint configuration, automatic project profiles, and the bundled ESLint runner
- `prettier`: shared Prettier configuration and the bundled Prettier runner
- `knip`: shared Knip configuration helpers and the bundled Knip runner
- `package`: merge-aware synchronization of the shared `package.json` tooling and Bun runtime contract
- `workflows`: canonical `.github/workflows/ci.yml` and `release.yml`
- `vscode`: canonical `.vscode/settings.json`, `extensions.json`, and `launch.json` for debugging the active file with Bun. Repository-specific launch configurations are preserved.

The package owns the supported Changesets CLI, ESLint, TypeScript ESLint, Prettier, Knip, security, React, React Hooks, React Native, import/sort, unused-import, and formatting-plugin versions used by consuming repositories. The Bun/Node runtime baseline and canonical Changesets/Atlas repository-rule values are owned by `@ankhorage/rules-repository` and rendered by Devtools.

## Bootstrap

For a fresh standalone Node ESM TypeScript package, supply the package identity, description,
repository links, license identifier and copyright owner,
keywords, and an explicit `--release-profile npm` or `--release-profile none` decision. The npm
profile creates public npm publication metadata and Changesets; the `none` profile creates a private
package without Changesets. GitHub visibility is separate: only pass `--github-visibility public`
or `--github-visibility private` when reconciliation should require that remote visibility. Author
repository metadata with `ankh devtools metadata init .` and complete the indicated fields.

```bash
ankh devtools init . --release-profile npm --base-branch main --license MIT --copyright-owner "Copyright Owner"
ankh devtools sync .
ankh devtools status .
ankh doctor validate .
```

Use `--dry-run` to preview initialization. The explicit base branch applies only to the npm release
profile and must match the managed release workflow. MIT, Apache-2.0, and ISC use their SPDX
templates with the supplied copyright owner; pass `--license-file` for another license, whose
source must contain that owner. Existing license and Changesets files are preserved.
The default build emits Node ESM and declarations from `src/index.ts`. Author package tests
before running `bun run test`.

The target path is optional and defaults to the current working directory.

Synchronization ensures `@ankhorage/devtools` is declared using the version of the provider performing the sync, installs the standard package scripts, applies the managed Bun runtime policy, and removes direct devDependencies for tools/plugins owned by devtools. When package metadata changes, sync runs `bun install` so installed dependencies and `bun.lock` match the synchronized manifest. Unrelated package metadata, dependencies, and scripts are preserved.

`devtools sync` does not upgrade the globally installed Bun executable. The managed version applies to repository metadata, Bun types, and GitHub workflows.

## Ankh provider

The package is discovered under the `devtools` category and exposes these capabilities:

- `devtools.apm.sync`
- `devtools.apm.validate`
- `devtools.lint`
- `devtools.changeset`
- `devtools.format`
- `devtools.knip`
- `devtools.init`
- `devtools.sync`
- `devtools.status`
- `devtools.agents.sync`
- `devtools.agents.status`
- `devtools.skills.sync`
- `devtools.skills.status`
- `devtools.eslint.sync`
- `devtools.eslint.status`
- `devtools.prettier.sync`
- `devtools.prettier.status`
- `devtools.knip.sync`
- `devtools.knip.status`
- `devtools.package.sync`
- `devtools.package.status`
- `devtools.workflows.sync`
- `devtools.workflows.status`
- `devtools.vscode.sync`
- `devtools.vscode.status`

The canonical command prefix is always:

```bash
ankh devtools ...
```

## Tool commands

```bash
ankh devtools changeset status
ankh devtools lint check
ankh devtools format check
ankh devtools knip check
```

These canonical commands delegate to the same bundled tools as the package binaries:

- `ankh devtools changeset <create|status|version|publish>` → `ankhorage-changeset`
- `ankh devtools lint <check|apply>` → `ankhorage-eslint`
- `ankh devtools format <check|apply>` → `ankhorage-prettier`
- `ankh devtools knip check` → `ankhorage-knip`

Operation commands own the canonical defaults for managed scripts:

```bash
ankh devtools changeset create
ankh devtools changeset status
ankh devtools changeset version
ankh devtools changeset publish
ankh devtools lint check
ankh devtools lint apply
ankh devtools format check
ankh devtools format apply
ankh devtools knip check
```

`lint check` and `lint apply` use ESLint's content cache; `format check` and `format apply` use
Prettier's content cache. A cold cache still evaluates the full applicable scope. The current
managed script contract, its Rules Repository dependency, and generated CI and release workflows
remain unchanged until the coordinated Major migration.

## Doctor migration sequence

Doctor #869 must first release support for canonical required-script metadata while the legacy
managed scripts remain current. With the bootstrap Devtools and Doctor releases installed in the
repository, verify that transitional state:

```bash
bunx @ankhorage/ankh devtools package status .
bunx @ankhorage/doctor validate .
```

Both commands must pass before moving a repository to the namespace. The bootstrap synchronizer
intentionally continues to render the legacy script contract, so it must not be used to claim that
`devtools:*` scripts are synchronized. The later Major release from Devtools PR #1150 is the only
namespace-writing synchronizer. Its executable cutover route is:

```bash
bun install --frozen-lockfile
bunx @ankhorage/ankh devtools package sync .
bunx @ankhorage/ankh devtools package status .
bunx @ankhorage/doctor validate .
```

The middle status command is required: it proves the canonical managed-file contract after sync,
before Doctor validates it. No compatibility alias is introduced; the legacy and namespace
contracts are validated by their respective released synchronizers. PR #1150 removes the legacy
commands as part of its Major cutover.

The synchronized package scripts are:

```json
{
  "scripts": {
    "devtools:changeset:create": "ankh devtools changeset create",
    "devtools:changeset:status": "ankh devtools changeset status",
    "devtools:changeset:version": "ankh devtools changeset version",
    "devtools:lint:check": "ankh devtools lint check",
    "devtools:lint:apply": "ankh devtools lint apply",
    "devtools:format:check": "ankh devtools format check",
    "devtools:format:apply": "ankh devtools format apply",
    "devtools:fallow:check": "ankh devtools fallow check",
    "devtools:knip:check": "ankh devtools knip check"
  }
}
```

## Repository synchronization

Synchronize or inspect every managed concern:

```bash
ankh devtools sync .
ankh devtools status .
```

Synchronize one concern:

```bash
ankh devtools agents sync .
ankh devtools skills sync .
ankh devtools eslint sync .
ankh devtools prettier sync .
ankh devtools knip sync .
ankh devtools package sync .
ankh devtools workflows sync .
ankh devtools workflows sync . --release-token-permissions-only
ankh devtools vscode sync .
```

Report one concern:

```bash
ankh devtools agents status .
ankh devtools skills status .
ankh devtools eslint status .
ankh devtools prettier status .
ankh devtools knip status .
ankh devtools package status .
ankh devtools workflows status .
ankh devtools workflows status . --release-token-permissions-only
ankh devtools vscode status .
```

Preview synchronization without writing:

```bash
ankh devtools sync . --dry-run
ankh devtools agents sync . --dry-run
ankh devtools skills sync . --dry-run
ankh devtools eslint sync . --dry-run
ankh devtools package sync . --dry-run
ankh devtools workflows sync . --release-token-permissions-only --dry-run
```

A dry run reports `would create`, `would update`, and `would remove` actions without mutating files. `status` exits with code `1` when managed state has drifted and `0` when it is current.

`workflows sync . --release-token-permissions-only` is an explicit, fail-closed repair for the
two repository-scoped release tokens in an existing `release.yml`. It validates the complete
recognized GitHub App token topology before changing only a missing `permission-workflows: write`
line. It never replaces the workflow or changes rollout-token permissions.

## Synchronization guarantees

Synchronization is deterministic and idempotent:

- missing managed artifacts are created
- outdated centrally owned artifacts are updated
- stale files in Devtools-owned skill trees are removed
- the managed Bun runtime version is applied consistently to package metadata and workflows
- Changesets-enabled repositories use the Devtools-owned runner without a direct `@changesets/cli` declaration
- package changes are followed by `bun install` after all managed files have been written, keeping installed dependencies and `bun.lock` synchronized without invalidating the running sync
- current artifacts are left untouched
- unrelated files and package fields are preserved
- repeated sync produces only `unchanged` results
- invalid target paths and write failures return a non-zero exit code
- create-only repository extension files are never overwritten after creation

The canonical workflow, VS Code, and skill files are packaged with `@ankhorage/devtools`; synchronization does not fetch mutable files from GitHub at runtime.

## Managed agent instructions

`ankh devtools agents sync` owns the repository-root `AGENTS.md` plus `CLAUDE.md` and `GEMINI.md` as symbolic links to that canonical file. The shared instructions are intentionally small and stable. The target repository's package name and description are rendered from `package.json`; the remaining content defines the unconditional current-architecture policy, directs structural work to the managed project-structure skill, and requires the canonical build, type, lint, Knip, Changeset, and formatting commands before pull request creation.

Only the current Ankhorage architecture is supported. Managed instructions reject deprecated APIs, compatibility aliases, shims, dual old/new paths, historical-state fallbacks, and migrations whose sole purpose is obsolete state. A canonical cross-package change requires affected repositories to update to the latest released public API.

Every Devtools-managed repository is standalone: its own checkout must be sufficient to install, build, test, and use it with declared dependencies and explicit configuration. Published packages are additionally consumer-agnostic and reusable outside Ankhorage. Sibling repositories/source imports, unpublished workspace/file/link coupling, hidden organization-local state, and hard assumptions about a consuming app, infrastructure, hosting provider, web server, container runtime, or deployment topology are architecture debt rather than supported exceptions.

## Managed repository skills

`ankh devtools skills sync` owns the complete `.agents/skills/ankhorage-coding-rules/` and `.agents/skills/ankhorage-project-structure/` trees from immutable Devtools release assets. It creates `.agents/` when missing, replaces stale managed files, and preserves unrelated skill directories. The Hexagonal Architecture vendor document is shipped unchanged as `ankhorage-project-structure/references/hexagonal-architecture.md`: it is a reference, not a separately selectable skill. Previously managed standalone Hexagonal skill files are retired through manifest-aware synchronization.

`.agents/.devtools-manifest.json` records the source Devtools version and SHA-256 hashes for every managed skill file. That ownership record allows status and dry-run to report drift and lets later releases remove stale owned files without deleting repository-owned skills.

Agent Skill scripts are always TypeScript files with a `.ts` extension and run with Bun. JavaScript skill scripts using `.js`, `.mjs`, or `.cjs` are not supported.

## ESLint profiles

`createConfig()` defaults to `profile: 'auto'`.

Automatic detection reads the consuming repository's `package.json` and delegates project trait detection to `@ankhorage/project-detector`. Dependency signals are considered across `dependencies`, `devDependencies`, and `peerDependencies`.

Profile precedence is:

```text
React Native / Expo
        ↓
react-native
        ↓ includes
react
        ↓ includes
base
```

A React or Next.js project selects `react`. A React Native or Expo project selects `react-native`. Everything else selects `base`.

An unusual repository can opt out of automatic selection:

```js
import { createConfig } from '@ankhorage/devtools/eslint';

export default createConfig({
  files: ['src/**/*.ts'],
  profile: 'base',
  project: ['./tsconfig.json'],
  tsconfigRootDir: import.meta.dirname,
});
```

The base profile enforces the shared TypeScript policy plus:

- maximum 50 effective lines per function
- maximum 300 effective lines per file
- modified cyclomatic complexity maximum 15
- security review for dynamic object access
- rejection of non-literal `require()` calls

The React profile adds React and React Hooks correctness rules. The React Native profile composes the React profile and adds the selected React Native style rules.

### Opt-in immutability

The default configuration does not add functional-programming immutability errors. A repository can opt into mutation and reassignment enforcement with `immutability`. The policy applies `functional/immutable-data` and `functional/no-let` to TypeScript. It applies `functional/no-let` plus native direct-write and standard array, Map, and Set mutator checks to non-type-aware JavaScript; the plugin requires TypeScript services to classify JavaScript mutating method calls, so the native checks retain that protection without parser failures. TypeScript already keeps its canonical `@typescript-eslint/prefer-readonly` rule; `functional/readonly-type` is intentionally excluded because it only selects a readonly syntax style rather than enforcing immutable data.

Without `files`, the policy covers every configured TypeScript and JavaScript source glob:

```js
export default createConfig({
  files: ['src/**/*.{ts,tsx}'],
  immutability: {},
  javascriptFiles: ['src/**/*.{js,jsx}'],
  project: ['./tsconfig.json'],
  tsconfigRootDir: import.meta.dirname,
});
```

Use `immutability.files` to apply the policy only to mutation-free domain or application paths. Its scope is always intersected with the configured TypeScript and JavaScript source globs. Keep provider adapters, UI/framework boundaries, and verified performance-critical mutation outside that list; this leaves every other canonical ESLint rule in force.

### Managed ESLint setup and local overrides

`ankh devtools eslint sync` centrally owns `eslint.config.mjs` and creates `eslint.local.config.mjs` once. Synchronization owns `eslint.examples.config.mjs` only while the root `examples/` tree contains repository-owned `.ts` or `.tsx` source. Declaration files and standard ignored trees such as `node_modules`, `dist`, and `build` do not make the wrapper applicable; JSON-only or otherwise non-TypeScript examples do not receive it, and synchronization removes the managed wrapper when the last applicable source disappears.

The canonical wrapper uses automatic profile detection and appends repository-owned flat-config entries:

```js
import { createConfig } from '@ankhorage/devtools/eslint';
import localConfig from './eslint.local.config.mjs';

const localEntries = Array.isArray(localConfig) ? localConfig : [localConfig];

export default [
  ...createConfig({
    files: ['src/**/*.{ts,tsx}'],
    project: ['./tsconfig.json'],
    tsconfigRootDir: import.meta.dirname,
  }),
  ...localEntries,
];
```

Use `eslint.local.config.mjs` for narrow repository-specific flat-config overrides, including temporary file-specific migration overrides. Synchronization preserves repository-owned root and local ESLint configurations in place.

Each public example lives in a named directory, such as `examples/basic-usage/*.ts`; example source files do not live directly under `examples/`. The examples wrapper uses root `tsconfig.eslint.json` and `tsconfig.json` when present and discovers TypeScript projects below `examples/`. This covers example directories included only by the root ESLint project as well as standalone applications with their own tsconfig. It applies the same shared policy and appends the same repository-owned local entries.

An existing consumer-owned `eslint.examples.config.mjs` requires explicit adoption before synchronization can replace it. Status, dry-run, and sync report an actionable error instead of overwriting or deleting it. Move its repository-specific overrides into `eslint.local.config.mjs`, preserving existing entries and the examples-only file scope; retain custom parser options there when needed. Remove the old examples config only after that transfer, then rerun sync and the examples lint. The generated wrapper carries a Devtools ownership marker and subsequent synchronization updates it normally. Do not mark an old consumer config as managed to bypass this transfer.

Repositories can lint their independently runnable examples explicitly:

```bash
ankhorage-eslint examples --config eslint.examples.config.mjs --max-warnings=0
```

## Prettier

`ankh devtools prettier sync` owns `.prettierrc.js`, emits the correct ESM or CommonJS wrapper based on the repository's `package.json` module type, and creates `prettier.local.config.js` once for narrow repository-specific options.

The consumer delegates formatting policy to:

```text
@ankhorage/devtools/prettier
```

The wrapper merges shared and local `overrides` in that order. Synchronization preserves repository-owned root and local Prettier configurations in place. A former shared-only Devtools delegate can be updated to the current managed wrapper.

## Knip

`ankh devtools knip sync` bootstraps `knip.config.ts` with:

```ts
import { createKnipConfig } from '@ankhorage/devtools/knip';

export default createKnipConfig();
```

`knip.config.ts` is create-only after bootstrap so repositories can retain narrow local entries, projects, ignores, binaries, dependencies, or switch to `createKnipMonorepoConfig()` without synchronization overwriting those extensions.

## Managed Bun runtime policy

The canonical Bun runtime contract is defined by `@ankhorage/rules-repository` and consumed by Devtools package and workflow synchronization. The current released contract is:

<!-- devtools-bun-policy:start -->

```text
Bun runtime       1.4.2
packageManager    bun@1.4.2
@types/bun        ^1.4.1
```

<!-- devtools-bun-policy:end -->

`@ankhorage/rules-repository` owns the canonical Bun and `@types/bun` literals. A released Rules update reaches Devtools as a normal dependency update; Devtools then renders that contract into `packageManager`, `@types/bun`, workflow setup versions, and `bun.lock`. The trusted owner workflow uses `bun scripts/sync-renovate-owner.ts sync repository` to regenerate those owner artifacts and `bun scripts/sync-renovate-owner.ts status repository` to reject stale rendered state. README documentation is generated separately by the release documentation pipeline through `bun run docs`; owner synchronization does not manage or validate the generated README. Do not duplicate runtime policy literals in Devtools.

## Managed package contract

`ankh devtools package sync` merge-updates `package.json` rather than replacing it.

It owns:

- the `@ankhorage/devtools` dependency version range
- removal of direct consumer `@changesets/cli` dependencies
- `packageManager` according to the managed Bun runtime policy
- the `@types/bun` development dependency according to the managed Bun runtime policy
- `devtools:lint:check`
- `devtools:lint:apply`
- `devtools:format:check`
- `devtools:format:apply`
- `devtools:fallow:check`
- `devtools:knip:check`
- `devtools:changeset:create`, `devtools:changeset:status`, and `devtools:changeset:version` for Changesets-enabled repositories

For normal consumers, `@ankhorage/devtools` is a devDependency. `@ankhorage/ankh` keeps devtools as a runtime dependency because it loads the provider. Devtools itself participates in the Bun runtime policy without attempting to install itself as a consumer dependency.

Synchronization refreshes `@ankhorage/*` resolutions and runs `bun install`, unless `--skip-dependencies` is passed to update only `package.json`. The managed release uses that option so versioning never updates dependencies.

When this managed package contract changes, synchronization runs `bun install`. This updates installed dependencies and `bun.lock` before sync completes. It also removes direct dependencies for Changesets and direct devDependencies for tools and ESLint plugins already provided by `@ankhorage/devtools`. Unrelated scripts, dependencies, metadata, and repository-specific configuration remain unchanged.

A repository participates in Changesets synchronization when `.changeset/config.json` exists or a canonical or replaced Changesets script key is present. This explicit rule migrates partially configured repositories while ensuring repositories without Changesets do not acquire release tooling. The repository continues to own `.changeset/config.json`, pending `.changeset/*.md` files, and its package release semantics. Direct `@changesets/cli` declarations, ambient `changeset` scripts, and `bunx changeset` workflow commands are not supported consumer forms.

## Managed GitHub Actions workflows

`workflows` owns exactly:

```text
.github/workflows/ci.yml
.github/workflows/renovate.yml
.github/workflows/release.yml
```

CI and Release render their `bun-version` from `@ankhorage/rules-repository`, the same repository-rule metadata used for `package.json`. They also render Changesets status, version, and publish commands from that central policy. The CI workflow installs that Bun version with the frozen lockfile, rejects pull-request `package.json` version rollbacks against the base revision, builds before repository-provider validation, runs `bunx @ankhorage/ankh doctor validate .`, and conditionally runs the Devtools lint, formatting, Knip, tests, typecheck, and strict `devtools:changeset:status` guard for pull requests. After a green change reaches `main`, Release compares the candidate with the highest stable npm publication before and after Changesets versioning, uses the scoped Ankhorage Renovate Sync App token to apply only a strictly greater version directly to `main` in a `chore(release)` `[skip ci]` commit, and publishes without creating a second Version Packages pull request. Release publishing calls the Devtools-owned runner through the synchronized package script; it never resolves an ambient or mutable Changesets executable. Changesets v3 creates the local release tags; the managed workflow pushes those exact tags and creates any missing GitHub Releases directly, without parsing Changesets’ human-readable publish output.

For the **first npm publication** of a new `@ankhorage/*` package, the organization publishing credential must be able to create/publish packages in the `@ankhorage` scope. With a granular npm token, grant package permission **Read and write (publish and stage)** to the `@ankhorage` scope or **All Packages**. If initial publication fails after Changesets has already pushed the release commit, correct the npm credential and rerun Release; the current unpublished version is reused and must not be bumped again. The managed workflow diagnoses this first-publish state separately from registry/network failures.

The Renovate workflow accepts only same-repository branches created by `renovate[bot]`. It calls the SHA-pinned `ankhorage/renovate` workflow to add a release Changeset for runtime Ankhorage dependency updates or an empty Changeset for dev-only updates. The trusted workflow scopes the Ankhorage Renovate Sync GitHub App token to the current repository and uses it only for the validated commit, allowing every normal pull-request CI workflow to start without manual approval. It never checks out or executes pull-request code in the privileged `pull_request_target` context.

### Renovate Actions event policy

The organization administrator owns the Actions event policy; Devtools does not configure it and consumers must not fork this managed workflow to work around it. Active organization policy **17974** (`Ankhorage Trusted Renovate`) applies to `~ALL` repositories and allows only the `pull_request_target` event for `.github/workflows/renovate.yml` through `restrict_action_events`. This is the reviewed exception required by the canonical Renovate workflow, not a general allowlist for privileged workflow events.

The policy was active before the following representative public-consumer Renovate runs, both of which completed successfully on 2026-11-27:

- [`ankhorage/permissions` run 45967122947](https://github.com/ankhorage/permissions/actions/runs/45967122947)
- [`ankhorage/state-legend` run 45967072619](https://github.com/ankhorage/state-legend/actions/runs/45967072619)

Those runs verify successful execution under the active explicit policy; they are not final verification of GitHub's December 2, 2026 default-enforcement change. After that change takes effect, the organization administrator must confirm a new public-consumer Renovate run under policy 17974 and use Policy insights to investigate any newly affected managed public repository. Retain the workflow's bot identity, same-repository head, `renovate/` branch, read-only permissions, SHA-pinned reusable workflow, and no-untrusted-checkout boundaries during that verification.

## Managed VS Code configuration

`vscode` owns exactly:

```text
.vscode/settings.json
.vscode/extensions.json
```

Unknown workflow and VS Code files are never deleted.

## Adding another managed concern

A new concern should:

1. live in its own sibling directory under `src/tools`
2. define only the files and behavior it owns
3. expose deterministic status and synchronization
4. add provider commands under `ankh devtools`
5. include dry-run, status, and idempotence coverage
6. document its central ownership and repository-owned extension points

## Package-owned APM release gates

A package opts in through `ankh.apm` in its `package.json`:

```json
{
  "ankh": {
    "apm": { "protocolVersion": 1, "descriptor": "./apm/update.json" }
  }
}
```

Include the descriptor in `files` and expose any executable extension with an explicit public
`exports` subpath. Use the released APM descriptor and extension types from `@ankhorage/apm/types`;
Devtools does not own or duplicate the protocol. Add `test:apm` to run the owner's deterministic
source-to-target fixtures, including skipped versions, unsupported old states, idempotency and
interruption recovery. A no-migration release still declares supported history explicitly and
can pass without an extension. Absence of metadata is reported as inapplicable, not migration-safe.

```sh
ankh devtools apm sync .
ankh devtools apm validate . --allow-owner-code --artifact /tmp/reviewed-owner.tgz
```

The standalone `ankhorage-apm-release sync|validate` binary runs the same operations. The public
`@ankhorage/devtools/apm-release` entrypoint exports `synchronizeApmReleaseDescriptorAsync`,
`validatePackedApmReleaseAsync` and `validateApmReleaseCandidate`; types are available from
`@ankhorage/devtools/types`. Programmatic callers can supply `previousDescriptors` to enforce
unchanged migration checksums and `relatedDescriptors` for cross-owner prerequisites. Owners
must include historical descriptors in their `test:apm` fixtures where their migrations require them.

Validation packs with lifecycle scripts disabled, reads only the packed descriptor, checks owner
identity, protocol/schema, migration/projection IDs, prerequisite graphs and public extension
capabilities using APM's canonical validators. Invalid metadata is a failure, not an opt-out.
`--allow-owner-code` is explicit permission to import the packed extension in a bounded child
process. The child is **not a security sandbox**; run only trusted owner code. Registry metadata
alone never grants this permission. Installed dependency resolution uses the repository's
frozen dependency graph; the package's own code is loaded through native public export resolution
from the extracted archive, never from the source checkout.

`--artifact` creates a new file containing exactly the validated bytes and refuses an existing
output. The JSON result includes SHA-512 integrity; `--expected-integrity` refuses a different
archive. Keep the retained archive immutable. The managed release workflow versions with
Changesets, synchronizes descriptor identity, rebuilds, runs `test:apm`, validates a fresh archive,
and publishes that same archive using `npm publish --ignore-scripts`, without repacking.
Authentication and network errors are not treated as an unpublished version. Packages without
APM metadata retain their existing Changesets publication path.

Producer order is: released APM protocol, validated owner package release, then consumer rollout.
Never declare an unpublished owner version. Project migration recovery is owned by APM and the
package's declared handlers; passing this release gate does not execute migrations against user
projects, deploy production services, or prove compatibility with shipped native binaries.
