# CI test jobs

[OpenCrane](../../README.md) › [Scripts](../README.md) › CI test jobs

**Running automated CI checks**

Push a change → **Run split CI jobs** → Verify every test ran

## What this is

Automated checks keep broken guides, architecture mistakes and failing tests out of the
repository without slowing down every pull request. These scripts spread tests across four
balanced parallel jobs, keep heavy computer-image and browser tests separate, and find the
base commit needed to stop new changes from increasing existing lint and file-size issues.

## Where it fits

GitHub Actions calls these scripts to choose jobs, share tests and supply the base
commit for lint debt checks. Vitest runs the root tests.

```mermaid
flowchart LR
  actions["GitHub Actions<br/>repository checks"] -->|chooses jobs and tests| ci["scripts/ci<br/>test jobs"]
  ci -->|prepares both fixture jobs| web["apps/web<br/>development build"]
  debt["scripts/check-lint-debt<br/>size limits"] -->|reads base commit| ci
  ci -->|runs files with one or two workers| vitest["Vitest<br/>root tests"]
  actions -->|builds the image for tool checks| computer["apps/computer<br/>test image"]
  ci -->|installs for browser use| chromium["Chromium<br/>test browser"]
  ci -->|pulls exact Linux images and retries downloads| docker["Docker<br/>test containers"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is this an allowed documentation-only pull request?"} -->|Yes| yesPath["Run documentation and security checks only"]
  decision -->|No| noPath["Run all test jobs"]
```

- Documentation-only pull requests run only the documentation and security checks when the
  base commit allows it, whereas pushes to the main branch always run every test job.
- The final check fails if any test file is missed or run twice, or if an excluded
  development-stack test has no recorded reason.
- Temporary image registry errors are retried with longer waits, while missing images and
  refused access fail straight away.
- Computer test builds reuse a matching pinned package image or rebuild from saved Debian
  packages, while recall checks use local scripted replies.
- README checks verify required guides, offline links, Mermaid syntax and workspace imports,
  while people decide the heading order and wording.

## What it is responsible for

- List libraries, registry test packages and app folders above five files, largest first. Run
  `nice -n 10 npm run lint:architecture` to see which ones grew.
  Check that every OpenCrane package loaded by a service or library appears in
  its runtime dependencies. Find re-exports and service listeners in libraries.
  Check which process starts each child and handles
  shutdown signals. Run `nice -n 10 npm run audit:architecture` for
  every path that needs attention.
- Check [which service can call another](service-access.mjs). For example, the
  dispatcher alone can read Budget's address or send saved event references.
  Tests alone use the encrypted settlement connection. Only Agent Gateway
  starts the signed command receiver. Check the four approved clients and flag a new
  consumer of the private command address. Keep Approver on Authz's read-only
  turn check. Reject Routines imports in its listener, handler and retry checks,
  including callbacks imported under other names. Only Server may create
  the private personal key client. Only Agent Gateway may run the verification
  agent's fixed account check.
- Resolve names in the [supplied source files](bindings.mjs) for architecture checks
  and the [event writer check](../event-writers.mjs). A local variable can hide an
  imported name, so both checks look at the declaration visible at the point of use.
- Compare [moved modules](module-moves.mjs) by their code and import bindings.
  A path change may split an import or add JSDoc. A changed function or
  removed summary requires its own review.
- Check package guides, examples, JSDoc and Angular state ownership.
- Check [TypeScript contracts and decisions](../README.md#how-to-run-or-test-it).
  Find every [Protocol project](protocol-types.mjs), including nested packages,
  and check that each one covers its tests.
  Compare new code with Git and keep the full list available for review.
- Run image and browser tests in parallel jobs.
- Balance four test jobs, called shards, using saved test durations and two workers each.
- Download pinned test images before tests, retrying temporary registry failures.
- Build the computer test image from saved Debian packages when a digest is recorded.
- Skip expensive jobs for documentation changes only when the base commit permits it.
- Refuse a passing result if a root test file is missing or runs twice.
- Require every dev-stack test to run in CI or have an exclusion with a reason.
- Find the [base commit](baseline.mjs) so lint can refuse increases in recorded
  size debt. Read related files from the same revision when checking a move.
- Save test reports on main so future changes can use measured times.

## Processes it handles

The longest files go to the shard with the least work assigned so far. Each shard
runs two workers so its database, NATS and OpenFGA fixture processes also have CPU
time. Image fixture files also use two workers, leaving CPU time for native agents. Browser
files run one at a time because concurrent Angular servers miss their startup
deadlines. A development build prepares Angular before tests start their own servers.

The image job runs the offline demo read through a real computer and local services.
It also checks assistant personas and shell tools with a local stand-in model.
It creates and reopens slide decks with the installed Python document tools.
It checks that the bridge receives only its allowed environment variables.
It restarts a computer with its runtime files kept and refuses a second supervisor.
It also checks native private tool discovery and recall calls with the generated
configuration. It checks delayed workspace output with the real native executor.
The recall check uses local scripted replies and no external model.
It installs Chromium because the screenshot test needs both.
The computer test image uses a public package image from GitHub's registry when its
digest is recorded and that image's label matches the current build inputs.
Otherwise, Docker builds those packages from the fixed Debian snapshot. The digest
names the exact image, so a later upload cannot change a CI run.
Chromium setup checks installed system packages first. When they are present,
it installs only the browser and avoids an apt update or package download.
The browser job also runs the hosted integration-row journey regression.
Fresh runners install missing packages from the Actions cache without downloading
them again. A cache miss downloads and saves the packages, with a time limit.

Each test job pulls the exact Linux amd64 test images before tests start containers.
It downloads each image directly, avoiding attached build records that the mirror
may not have cached. Temporary registry failures, including missing content during
a download, rate limits and quota errors, get a few retries.
Increasing waits allow a per-minute quota to reset. Missing images and access
refusals stop the job immediately and keep the registry message.

Each test job saves a small list of its files. The final `ci-ok` job compares
those lists with all the files Vitest finds. It follows local helper imports and
scripts launched by tests. A test that reaches Playwright or the image helpers
must join a fixture group. Both fixture jobs must pass. Documentation-only pull
requests run documentation checks and the event security tests. Main pushes
always run all jobs.

The checks job also compares every dev-stack test file with its Node test commands.
Any excluded test needs a named reason. It reuses Chromium for the budget editor
and ownership controls, running those two browser files one at a time.

The [size report](size-report.mjs) shows source and test lines for each app and
library package. A library can have several packages. For example,
`libs/agents/shared` and `libs/agents/personal/onboarding/welcome` each have a row.
The report also compares the last two weeks on main and shows what a pull
request adds and removes. It sets no pass or fail threshold.

The [counting rules](README.robot.md#size-report) explain which files contribute
to each total and how the report handles a package move.

## How to run or test it

Run these from the repository root. The [quality runner](quality.mjs) prints
each result, continues after a failure and returns a failed status if any
check failed. The summary shows outstanding findings and how many block
this change. A strict audit treats every outstanding finding as blocking.

| Command | What it checks |
| --- | --- |
| `nice -n 10 npm run quality:docs` | Guides, workspace graph, links, release notes and event catalogue |
| `nice -n 10 npm run quality` | All lint commands, source types, event catalogue and CI tools |
| `nice -n 10 npm run quality:strict` | The complete inventory for checks being introduced gradually |
| `nice -n 10 npm run quality:full` | Source checks, Angular build and tests, then the root test suite |

Run the full suite only when no live-view qualification batch is running.
GitHub Actions distributes these tests across jobs and also checks the built
images, infrastructure and shipped dependencies. Verify a fresh installation
and review the domain decisions separately.

```sh
nice -n 10 node --test scripts/ci/*.test.mjs
nice -n 10 node scripts/ci/run-tests.mjs fixtures-image
nice -n 10 node scripts/ci/run-tests.mjs fixtures-browser
```

The fixture tests need Docker, PostgreSQL, Chromium and the built test image.
The [test details](README.robot.md) explain their setup.

When the package list, launcher, Codex lockfile or snapshot date changes, the
[base image workflow](../../.github/workflows/base-image.yml) builds a new image
on the main branch. It can also be started by hand. The package
must be public so CI can download it without a registry password. The owner sets
that visibility once on the GitHub package page. After the workflow finishes, its
digest goes into [base-image-digest.txt](../../apps/computer/test/base-image-digest.txt)
and its printed build inputs hash goes into
[base-image-inputs.txt](../../apps/computer/test/base-image-inputs.txt).
CI builds from source if either file is empty, the current inputs have changed, or
the registry image's label cannot be checked or does not match those inputs.

## Where to read more

- [Test details and limits](README.robot.md).
- [The CI workflow](../../.github/workflows/ci.yml).
- [The computer image](../../apps/computer/README.md).
