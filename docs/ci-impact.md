# Impact-aware CI

The Devtools-managed CI workflow runs an impact planner after frozen installation and before the build gate.
The optimization applies to pull requests only. Pushes to `main`, manual runs, and release
validation are **full runs**. The existing lint, typecheck, formatting, Doctor, APM, Knip, and
Changesets checks are unchanged, except that typecheck may reuse direct successful evidence as described below.

## Reusing validation for mechanical fixes

The managed workflow records the PR base, head and checked-out merge tree before validation.
For a subsequent same-repository PR push it queries the preceding run and its exact attempt
using the read-only Actions API. The previous head must be an ancestor of the current head,
its reconstructed merge tree must match the recorded context, and the base and changed-path
impact must remain identical. Only directly successful named steps in that run can be reused.
A failed, cancelled, missing or skipped step is not evidence; if a prior lint/format failure
prevented a later step from executing, that step still runs. No older run is substituted.

Reuse is deliberately limited to modified regular TypeScript source files under `src/` with
equal TypeScript printer output and equal canonical Prettier output under the unchanged
configuration. Test files, sensitive directives, file additions/removals, mode changes,
configuration/workflow changes and unsupported transformations fall back to ordinary validation.
Semantically neutral lint fixes that satisfy the same proof are eligible; arbitrary ESLint
autofix output is not evidence. Lint and formatting are always rechecked, as are Doctor,
APM, Knip, Changesets and configured Atlas checks. Build is retained if a remaining runtime
check needs it or the repository is Devtools, Doctor or an APM owner.

The run summary records the source run, attempt, revision and reused checks. The required
`validate` job always remains subject to its existing policy. External jobs continue to use
the ordinary impact output; they do not inherit successful evidence from the managed job.
Main, manual and release validation are not pruned by reuse. Missing API access or unverifiable
history results in ordinary validation.

## Unit tests

When `scripts.test` is exactly `bun test`, a source-only PR uses
`bun test --changed=<pull-request-base-sha>`. Bun 1.4 examines transitive static imports to
select affected tests. If a repository uses another runner or an unrecognized test script,
the planner runs `bun run test` without pruning.

Changes to package metadata, lockfiles, global configuration, managed workflows, agent skills,
and setup scripts trigger full tests. Missing or invalid Git history, renames, and removals
also trigger full tests. PRs with documentation-only changes skip unit and smoke suites.
The plan and reasons are published in the GitHub Actions run summary.

### Mandatory unit tests

Tests that read the file system, such as architecture, ownership or export tests, have
dependencies that Bun's static import graph cannot see. Declare them as explicit files:

```json
{
  "ankh": {
    "ciImpact": {
      "unit": {
        "roots": ["src"],
        "always": ["src/architecture/ownership.test.ts"]
      }
    }
  }
}
```

A changed run first executes the graph-selected tests and then every `always` file, with the
same flags. A file that the graph also selects therefore runs twice. Documentation-only PRs
still skip both, and full runs do not execute the list separately.

Each entry must be a repository-relative Bun test file (`*.test.*`, `*.spec.*`, `*_test.*` or
`*_spec.*`) below one of the `roots`, so that full runs cover it. A listed file that does not
exist fails the changed run. An invalid `unit` declaration that contains `always` runs the
full `test` script instead of relying on the import graph.

## E2E and Smoke

By default, declared `test:e2e`, `test:smoke` and `test:standalone` scripts run in full
on non-documentation PRs. To enable _suite-level_ selection, opt into explicit and complete
ownership of every E2E/Smoke suite in `package.json`:

```json
{
  "ankh": {
    "ciImpact": {
      "complete": { "e2e": true, "smoke": true },
      "suites": [
        {
          "kind": "e2e",
          "script": "test:e2e:auth",
          "paths": ["src/features/auth/**", "e2e/auth/**"]
        },
        {
          "kind": "e2e",
          "script": "test:e2e:checkout",
          "paths": ["src/features/checkout/**", "e2e/checkout/**"]
        },
        { "kind": "smoke", "script": "test:smoke:auth", "paths": ["src/features/auth/**"] }
      ]
    }
  }
}
```

Every listed script must exist under `scripts`. A mapping supports exact repository-relative
paths and `folder/**` prefixes only. **Complete means exhaustive**, including transitive shared
code and global suite dependencies. If any changed file cannot be assigned, or the manifest is
missing/incomplete, the entire suite family runs rather than being skipped.

Playwright's `--only-changed` is an optional prioritization heuristic, **not proof** that
other E2E scenarios are unaffected. It must not replace complete declarative suite ownership.
Do not automatically run only changed E2E test files as a release gate.

The workflow keeps one `validate` job. Individual test steps show skipped or passed status;
the planner prints the reason, mode, and selected scripts for each family.

### Execution ownership

Each suite may declare `execution`. `managed`, the default, runs the script in the `validate`
job. `external` means a repository-owned workflow job runs it, for example because it needs
another runner or platform:

```json
{
  "ankh": {
    "ciImpact": {
      "complete": { "e2e": true },
      "suites": [
        { "kind": "e2e", "script": "test:e2e:web", "paths": ["src/**", "e2e/web/**"] },
        {
          "kind": "e2e",
          "script": "test:e2e:ios",
          "execution": "external",
          "paths": ["src/native/**", "e2e/ios/**"]
        }
      ]
    }
  }
}
```

The same impact analysis decides both kinds. External suites keep their own `selected`,
`skipped`, or `full` entry in `jobs`; the managed runner only omits their execution and marks
them `(external)` in the run summary. The family `mode` still describes the analysis, so a test
step can pass without running anything when only external suites are selected.

Delegation needs a family with `complete: true` and a valid mapping. A family with at least one
external suite then runs its listed suites in full runs **instead of** the aggregate `test:e2e`
or `test:smoke` script, which could execute external suites again. List every suite of that
family. A declared `test:standalone` script still runs unless it is itself an external suite.

Nothing is delegated if the family is incomplete or invalid. This includes an unknown
`execution` value and an external script that is declared more than once, also across families.
The family then runs in full as if no suite were external, so a mandatory suite is never
skipped, although the managed job may run a script that an external job also runs.

Devtools does not create external jobs. The repository must run every external suite on pull
requests according to its `jobs` decision, and on pushes to `main` and manual runs, where each
decision is `full`. The managed Release workflow reads those results before it publishes.

### Release gate

`ankhorage-ci-impact verify-release` runs in the managed Release workflow before the release
commit is pushed. It starts no tests. It waits for the push runs that already exist for the
release source commit and blocks publication unless every declared external suite passed there.

A step counts as evidence for a suite only when:

- its workflow runs on `push`, its job checks out the triggering commit (no `ref` or
  `repository`), and neither job nor step sets `continue-on-error`;
- `bun run <script>` is its own unguarded line: no `&&`, `||`, pipe, enclosing shell block,
  `set +e`, custom `shell` or `working-directory`;
- the step, and every matrix job that carries it, concluded `success`. A missing, skipped,
  cancelled or unmatched job or step blocks.

A run that has not appeared after about five minutes, or not completed after about an hour,
blocks. Rerun Release once acceptance is green for that commit.

The source commit is the synchronized `main` commit, or the parent of a
`chore(release): version packages [skip ci]` commit during recovery. The candidate may differ
from it only in the `version` field of `package.json`, `.changeset/*.md`, `CHANGELOG.md`,
`README.md` and `paradox/`. Any other difference, including every `bun.lock` change, blocks:
acceptance never ran against it. An already published version needs no evidence.

A proven published recovery does not run the gate at all, because the historical release commit may
install a Devtools version without `verify-release`. The npm lane requires the published release
recovery detection; the artifact lane requires a non-draft GitHub release with all release assets.

## External workflow jobs

`@ankhorage/devtools` publishes the planner as both the `@ankhorage/devtools/ci-impact`
subpath and the `ankhorage-ci-impact` binary. Separate workflows use the binary after their
normal frozen dependency installation; they do not copy the planner or import Devtools source:

```yaml
jobs:
  impact:
    runs-on: ubuntu-latest
    outputs:
      impact: ${{ steps.plan.outputs.impact }}
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - run: bun install --frozen-lockfile
      - id: plan
        env:
          ANKH_CI_BASE_SHA: ${{ github.event.pull_request.base.sha }}
        run: ankhorage-ci-impact plan

  acceptance-account:
    needs: impact
    if: fromJSON(needs.impact.outputs.impact).jobs['test:e2e:account'].state != 'skipped'
    runs-on: ubuntu-latest
    steps:
      - run: bun run test:e2e:account
```

The `impact` output is one JSON line that cannot interpolate repository values into a shell.
Its versioned shape is `{ version, plan, jobs }`; each key in `jobs` is a fully declared
`ankh.ciImpact.suites[].script` and has `state` (`selected`, `skipped`, or `full`), `reason`,
and `fallback`. A `full` decision always has `fallback: true`; it is emitted for unavailable
or unsafe diffs, global/tooling/configuration/lockfile changes, invalid declarations, and
unmapped or overlapping ownership. The existing `unit`, `e2e`, and `smoke` scalar outputs remain
available to the managed workflow.

A skipped conditional job is neither an implicit successful test nor a suitable required branch
check. Keep an always-running, non-pruned validation or aggregation job as the required check;
make individual conditional suite jobs informational. This preserves a visible status for every
intentional skip and prevents branch protection from treating a missing job as evidence.

## Rollout

After a Devtools release, repository synchronization installs both
`.github/workflows/ci.yml` and `.github/scripts/ci-impact.ts`. Repositories opt into E2E and
Smoke mapping only after their suite ownership has been reviewed and validated in CI.
