# CI test contracts

`fixture-tests.mjs` owns the file list and the arguments passed to Vitest.
It assigns files to `fixtures-image` and `fixtures-browser`.
The image group includes screenshot-browser, which also needs Chromium, and the
offline demo read test, which uses packaged Codex and local services.
`assistant-native.test.ts` checks the approved persona and real shell tool with a
stand-in model in the image job, where the computer image is built.
`supervisor-restart.test.ts` uses that installed image to check a container restart
with its runtime files kept, and refusal of a concurrent second supervisor.
It also runs `codex-config.test.ts` with pinned native Codex, the generated private
configuration and the real MCP proxy inside a disposable container.
`document-tools-native.test.ts` runs in the image group. It creates and reopens
a PowerPoint deck using both installed Python names through native shell commands.
`workspace-native-output.test.ts` checks stdout arriving after an empty native
executor poll, using the same disposable computer image.
`terminal-native.test.ts` checks the read-only Tk window and live command
notifications using the same image. `terminal-environment.test.ts` checks the six
allowed bridge environment variables in a real protected computer process. It runs
in this image group too; ordinary shards do not build the computer image.
`web-command-users.test.ts` runs the shell and reply writer as separate users.
It checks two pages and a plain refusal with the packaged replies folder permissions.
`private-recall-call.test.ts` uses the same image with networking disabled.
It checks one native recall reply and refusal cases using a local scripted model.
Its preparation evidence is test-only; it does not qualify backend or gateway access.
Approvals, live-view-k3d and screenshot-browser keep their existing opt-in flags.
Chat-browser launches three scripts that use Chromium. No test retries are added.

Ordinary shards pass `--maxWorkers=2`. Each test file may also start NATS,
PostgreSQL and OpenFGA fixture processes. Leave CPU time for those services while
keeping their existing read and authority deadlines. Browser fixtures keep one
worker; image fixtures use two workers so native agents retain CPU time too.

`run-tests.mjs` calls `npm test`, preserving its pretest tool downloads.
The root configuration includes registry tests in `tests/events/*/test` on the ordinary
shards. Keep these packages within five files including any helpers. Import public Events
contracts directly. The dependency check rejects imports from apps and other domains.
Before fixture tests, it builds apps/web in development mode to warm Angular's
compiler cache, which apps/web enables in CI as well as locally.
A failed build stops the job.
`test-files.mjs record <group>` reads Vitest's JSON report and saves relative paths.
`test-files.mjs verify` reads the complete `vitest list --filesOnly --json` output
from the checks job and all downloaded file lists. The final gate needs only Node;
it does not repeat the npm install. Missing, duplicate and unexpected files fail.
Missing reports and failed jobs also fail `ci-ok` during a full run.
The gate requires both fixture jobs, alongside checks and all four shards.
The check for missing fixture entries runs during every successful CI run,
including main pushes; it is not only a unit test. The guard follows literal
relative JavaScript/TypeScript paths and repository-root `scripts/` paths through
helpers and child scripts. It stops at repeated files so circular imports finish.
It does not evaluate computed paths or run the referenced code.

The JSON report includes files whose existing tests are skipped. This check proves
file selection, not execution of opt-in journeys. Angular tests and infrastructure
checks keep their separate steps in the checks job.

`dev-stack-tests.test.mjs` discovers every `.test.ts`, `.test.mjs` and `.test.js`
file under `infra/dev-stack/`, including subfolders. It checks literal file paths
in the workflow's Node test commands. Missing files fail with their paths.
Its `excludedTests` object holds exclusions and their reasons.
`terminal-masking-journey.test.ts` needs a claimed fresh dev stack and its private
sign-in settings, so it runs separately from CI.
The check rejects empty reasons, removed files and exclusions that also run in CI.
Computed paths and shell globs are not counted as explicit test selection.

The checks job reuses its installed Chromium for `browser-budget-editor.test.ts`
and `browser-ownership.test.ts`, with `--test-concurrency=1`. The budget editor
test builds the website once for both of its tests. Other infrastructure tests
keep their existing concurrency. No extra job or browser installation is added.

Each job writes `.tools/ci/report.json` and `.tools/ci/files-<group>.json`.
Only the file lists are uploaded on pull requests. Main pushes also retain full
reports for seven days. The refresh command below rebuilds timing estimates from these reports.
The image fixture reads `apps/computer/test/base-image-digest.txt` and
`apps/computer/test/base-image-inputs.txt` with `base-image.mjs`.
The first file accepts an empty value or one lowercase, complete sha256 digest.
The second holds the hash of the files used to build that image. Empty files or
changed inputs run Docker Bake from source. A matching pair prompts CI to inspect
the exact registry digest. CI uses the public
`ghcr.io/elewa-git/opencrane-ci-computer-base` image only when its
`io.opencrane.ci.base-inputs` label matches the current inputs hash. A missing label,
different label or registry error runs Docker Bake from source. The registry path
does not evaluate either snapshot apt stage. The hash covers the Dockerfile,
`.dockerignore`, `apt.lock`, launcher source and both Codex package files.
The publisher puts the same hash in
the image label `io.opencrane.ci.base-inputs`. The base workflow runs on main when
these files or the workflow change. Its manual trigger can refresh the same tag.
It uses standard runners and no Actions build cache.
Record the workflow's printed digest and hash in a follow-up change after the owner makes
the GitHub package public in the web page. Do not change package settings by API.

For a local fixture run, build with
`nice -n 10 docker buildx bake -f apps/computer/test/upload-bake.hcl --load`,
install the pinned Chromium with `npx playwright install chromium`, and set
`PG_TEST_URL` to a disposable PostgreSQL instance. See the root working rules
for database creation and cleanup. Run test commands under `nice -n 10`.

## Test image downloads

`pull-test-images.sh` runs once before Vitest in each shard and both fixture jobs.
It pulls the MinIO, ClamAV base and OpenFGA digest pins from
exactly the registries used by the test helpers. Each pin selects the linux/amd64
image manifest rather than its multi-platform index. The adjacent comments keep
the original index digests. The manifests came from each exact index using
`docker buildx imagetools inspect --raw <registry/image:tag@index-digest>` and
selecting the entry with `platform.os: linux` and `platform.architecture: amd64`.
The helper-pin test checks all three selected digests against the pull commands,
test helpers and ClamAV Dockerfile. Docker then reuses those images
for container starts and local builds. The locally built computer and ClamAV
images keep their existing build steps. PostgreSQL still uses the workflow's
service container; it starts before job steps and is outside this retry helper.

Each pull has at most four attempts, with waits of 10, 30 and 60 seconds plus
0–2 seconds of random jitter per wait. Total waiting is at most 106 seconds per
image. Each attempt has a 90-second limit and is forcibly stopped after another
5 seconds. The four attempts and waits take at most 486 seconds per image,
excluding time spent starting commands and printing output.

The script retries HTTP 429, “Too Many Requests”, “toomanyrequests”, “Quota exceeded”
and “rate limit” messages, ignoring letter case. It also retries HTTP 5xx, timeouts,
connection resets, unexpected EOF errors, `failed to copy: httpReadSeeker` and
`could not fetch content descriptor` errors. Unknown digests, HTTP 404, unknown
manifests and access refusals stop immediately, even if another line mentions a
temporary failure. Unrecognised errors also stop immediately. Every failed attempt
prints Docker's original message. There is no tag or registry fallback.

The script tests use fake Docker and sleep commands, so they never wait for real.
They cover two quota errors followed by success, the retry and wait limits,
case-insensitive messages and immediate failure for permanent errors. They also
compare the pull list with the helper and Dockerfile pins and check all three
workflow job types. The missing-attestation regression uses the full CI error,
then succeeds on the next fake Docker pull. Manifest and access errors still stop
immediately, including when the same message mentions a content download failure.

### Missing mirror attestation investigation

Main run 40751999121, attempt 1, job 123041036623 used hosted image
`ubuntu-26.04` version `20261025.179.1`. Its `docker info` reports Docker 29.4.2,
`Storage Driver: overlayfs` and `driver-type: io.containerd.snapshotter.v1`.
The [Docker image-store documentation](https://docs.docker.com/engine/storage/containerd/)
explains its support for indexes and attestations. The
[Docker pull code](https://github.com/moby/moby/blob/master/daemon/containerd/image_pull.go)
selects a platform and also follows the attached attestation manifests through
`referrersForPull`. Selecting a platform alone does not remove that path.

The ClamAV index lists amd64 image manifest
`sha256:24b4b24c303efed21633b29d61096fab4a8a7e158a595149238c7bef7b39873c`
and its attestation manifest
`sha256:7bd6630447bd85aa0a388e919ef7edeedfc8ba99b9bb0b09fe0a423d285b905e`.
Inspecting the latter through the same mirror identifies the failed blob
`sha256:17936259c48931f4b8d8acc21b6f7552e4c80722dce1be36c954be28a50cdbf2`
as an `application/vnd.in-toto+json` layer with SPDX document metadata.
It is a software bill of materials, not a filesystem layer. Pulling the image
manifest directly avoids the index and its attached build records.

Local attempt on 28 October 2026: the original `docker pull` command succeeded
on Docker 29.8.2 with the containerd image store. It reported an up-to-date image;
this cached machine did not reproduce the missing remote blob. No daemon settings
or shared images were changed to force a cold pull. Hosted confirmation after
the fix remains NOT RUN until the CI watcher records the draft PR run.

## Timing evidence and remaining work

The main runs below use the current 4-CPU layout. Times come from the GitHub
Actions jobs API and include setup and cleanup for whole jobs. After times are
NOT RUN here: the builder stops after opening the draft PR. The CI watcher
records the pushed head's results when its run finishes.

| Job or step | Run 39811688691 | Run 39825839854 | After |
| --- | --- | --- | --- |
| Checks job | 5m 57s | 5m 03s | NOT RUN |
| Shard 1 job | 9m 31s | 10m 12s | NOT RUN |
| Shard 2 job | 8m 39s | 9m 53s | NOT RUN |
| Shard 3 job | 9m 43s | 9m 03s | NOT RUN |
| Shard 4 job | 10m 15s | 8m 56s | NOT RUN |
| Combined fixture job | 21m 44s | 12m 26s | Replaced by two jobs |
| Image fixture job | Included above | Included above | NOT RUN |
| Browser fixture job | Included above | Included above | NOT RUN |
| Upload image build | 1m 47s | 1m 49s | NOT RUN |
| Chromium setup | 9m 52s | 19s | NOT RUN |
| Combined fixture build and tests | 9m 02s | 9m 23s | Split between jobs |

`install-chromium.sh` uses Playwright's read-only dependency check. A temporary
apt setting disables upgrades for this check, so an available upgrade does not
make an installed package appear absent. This setting applies only to the check.
When all packages are installed, setup downloads only the pinned browser files.
Otherwise it installs cached `.deb` files with `apt-get --no-download` and checks
again that all required packages are present. A missing, incomplete or unusable
cache falls back to Playwright's dependency installer. Both package installation
paths have a 180-second limit, followed by forced termination after 10 seconds.
An unsuccessful fallback or browser install fails the job.

The checks, image and browser jobs use `actions/cache@v4` for the downloaded
archives at `.tools/ci/chromium-debs/*.deb`. Their shared key includes the runner
operating system, architecture, `ImageVersion` and installed Playwright version.
There are no partial-key restores. The installer retains downloaded packages for
the cache; `CHROMIUM_DEB_CACHE` changes their directory for script tests.
The script tests cover offline cache installation, bounded downloads, incomplete
and unusable caches, and failure propagation. They use fake commands.
The script prints elapsed seconds; Actions also records step times.

Local apt smoke check on 22 October 2026: a fresh `node:22-bookworm-slim` container
downloaded and retained 111 dependency archives in 68 seconds. A second fresh
container installed those packages in 33 seconds with networking disabled, then
passed Playwright's dependency check. Both runs used the real script and apt;
shell wrappers skipped the browser download and replaced sudo because the
containers ran as root. These are Debian package setup times, not hosted Ubuntu
job times. Hosted cache transfer and Ubuntu runner installation remain NOT RUN.

Local measurement on Ubuntu 24.04, 22 October 2026: the dependency check took
3.7 seconds. Complete setup took 5.7 seconds with system packages and browser
files already present. These measurements do not predict cold hosted downloads.

## Duration estimates

`sequencer.mjs` supplies Vitest's `sequence.sequencer` class. It sorts by decreasing
saved duration, then by path, and assigns each file to the least-loaded shard.
Tied shard loads choose the lowest shard number. Unknown files cost 30,000 ms.

`test-timings.json` is generated compact JSON, sorted by path. Its initial values
are the medians of the six earlier runs' per-file millisecond samples, without
scaling for the newer runners. Rebuild it from all downloaded shard and fixture
JSON reports, supplying the original checkout path recorded in those reports:

```sh
node scripts/ci/refresh-timings.mjs <worktree> reports/*/report.json
```

Refresh from complete, successful runs in a separate small PR.

Estimated sums: 23.66 minutes for four shards, 18.93 for five and 15.77 for six.
These include defaults, exclude setup and do not predict parallel worker speed.
Keep four until hosted times show whether setup or fixtures become the limit.

## Documentation-only decisions

The first job runs the base commit's standalone `select.mjs`, using both commits'
file names from `git diff --no-renames`. This includes deleted and renamed code.
Only pull requests with at least one changed file can select `docs`. Allowed paths
are `docs/**`, `changes/**`, and files ending in `.md` or `.png`.
`docs/process/evidence/**`, `.github/**`, the decision script, sequencer and timing
data always need a full run. Pushes and manual runs always need a full run.

Only the exact output `docs` skips shards, fixtures and full checks. Empty or
unknown output, or a failed decision job, runs everything. The first rollout
also runs everything when the base commit has no decision script. The gate allows
skipped shards and fixtures only for `docs`, with successful documentation checks.

The documentation step runs `lint:docs`, `lint:readmes`, `lint:guides`,
`lint:workspaces`, `lint:links`, `lint:changelog` and `check:events`. Changing
only the catalogue still has to match the registry and its subscriptions.
Both paths use the same locked dependencies installed at the start of the job.
`select.test.mjs` runs the workflow's documentation commands in a temporary Git
repository with a ticket reference in a folder guide. Only the README checker runs
for real; the other npm commands are replaced. The test requires the README error
and refuses any npm installation command.

## Fixture startup

The earlier local fixture run failed in audit-browser and integrations while
Angular still printed “Building…” at their existing 60-second deadlines. Both
files start `ng serve`; two workers could compile the same app at once.
Serial execution still failed cold startup: a development build took 66.13 seconds.
Both fixture jobs prepare that build before tests so their servers reuse the
compiler cache. They keep two Angular build workers. Image files now use two
Vitest workers because native agents also need CPU time during these tests.
Browser files keep one worker: a local three-worker run with four available CPUs
failed both chat browser scripts, audit-browser and integrations while Angular
still printed “Building…”, despite the prepared build. Test deadlines stay unchanged.

Local qualification on Ubuntu 24.04 with Node 22.23.3, 22 October 2026: image
fixtures with three workers passed 36 tests in 197.05 seconds. The existing
screenshot opt-in test was skipped. The three-worker browser experiment failed
four startup checks; 159 tests passed and three existing opt-in tests were skipped.
The retained one-worker browser group is NOT RUN locally after that experiment.
Hosted qualification and the separate image/browser job times remain NOT RUN.

## Base commit for debt checks

`baseline.mjs` exports `baseCommit()`, `readAtBase(path)` and
`mustNotRise(label, before, after)`. `baseCommit()` prefers `BASE_SHA`, then
`git merge-base origin/main HEAD`, then returns `undefined`. `readAtBase` reads
that commit's file, returning `undefined` for a missing file or unavailable base.
`mustNotRise` returns a problem line only for an increase.

The Lint step sets `BASE_SHA` to the pull request base SHA. Main pushes use the
merge-base fallback. `scripts/check-lint-debt.mjs` checks actual directive comments
in JavaScript and TypeScript under apps, libs, scripts and `tests/fixtures`.
It checks tracked files and new files that Git does not ignore. A move has
the same result before and after staging. The installed TypeScript parser
keeps example strings out of the comment list.
The checker requires the documented numbered file-limit comment, rejects duplicate
comments and other inline size-rule settings, and compares the exact exception list
and per-rule suppression totals.
A missing base skips comparison, while missing ledgers allow their initial creation.
A change introducing `.prettierrc.json` may increase debt once; existing comment
and configuration checks still run. `baseline.test.mjs` uses Node's test runner;
`../check-lint-debt.test.mjs` uses Vitest with disposable Git repositories.

## Size report

`size-report.mjs` owns classification for current tracked files and Git numstat.
The checks job runs it after the grouping tests, including documentation-only PRs.
`BASE_SHA` and `HEAD_SHA` use the same event commits as the select job.
Main history uses first-parent commits, no renames, and committer timestamps.
Local runs reuse `baseline.mjs` to find the main merge base, falling back to HEAD
when no remote base exists.
The exact seven-day boundary belongs to the recent week. The fourteen-day boundary
belongs to the previous week. Git skips binary files in the line totals.

Package rows come from tracked `apps/*/package.json` files and library manifests at
any depth below `libs/`. Count each tracked file once under the nearest matching
manifest. Count newline bytes as `wc -l` does. Show the test to source ratio to
one decimal place, or `n/a` when the package has no source lines.

For current files, weekly changes and pull requests, use these categories.

- **Tests** include `*.test.ts` and `*.spec.ts` anywhere in an app or library,
  plus every file under its `test/` folder, including fixtures.
- **Source** includes the remaining `.ts`, `.html` and `.css` files under `src/`.
- **Evidence** covers `docs/process/**`. Other paths count as **other**.

For apps, only the immediate `apps/*/src` and `apps/*/test` folders count as roots.
For libraries, use the first `src` or `test` folder below the domain. For example,
a fixture in `libs/agents/shared/test/src` still counts as a test.
Git changes use the path alone, so a deleted file under `libs/auth/src` counts
as source even after its package has moved to `libs/auth/main`.

The script prints Markdown and a final `size-report:` JSON line, and appends the
same output to `GITHUB_STEP_SUMMARY`. Collection and summary-write errors retain
the cause in the log and exit zero. The report sets no size or ratio threshold.

## Comparing new quality rules

`qualityBase()` verifies the comparison commit. On the original migration branch,
the initial inventory is the last commit before the new rules were recorded.
A later pull request base takes precedence. A clone without that history uses
its own merge base with main, or HEAD for local edits. CI sets `BASE_SHA` to
the pull request base or the commit before a main push. This keeps the
existing read, writer, dependency and implementation checks on that same
revision. Set `QUALITY_BASE_SHA` locally to test only the new rules against
another commit. An invalid explicit revision fails the comparison.

## Architecture inventory

`npm run lint:architecture` reads tracked and new files under apps and libs.
The previous inventory comes from Git blobs read in one batch. Both inventories
use the same rules. A sixth file or growth above five fails the check. Library
counts cover nested code, tests, types, styles and templates in one workspace.
Each app folder has its own count. Guides, data, manifests and build settings
do not contribute. A library over five goes to review. Split an app folder by
responsibility. Removing files elsewhere gives neither group more room.

The `runtime-dependency` check compares literal OpenCrane imports against
`dependencies` in the app or nearest library manifest. Include side-effect imports,
re-exports, `import()` and `require()`. Ignore self-references, tests, `import type`,
`export type` and type queries. With `verbatimModuleSyntax`, marking just the names
inside the braces as types leaves an import that loads the package. Use
`import type` for a declaration that should disappear at runtime. Review computed
module names separately. Regenerate the [workspace graph](../../docs/architecture/workspaces.md)
when a runtime dependency changes.

The architecture check prints a separate table after the rule counts. The
same table goes to `QUALITY_STEP_SUMMARY` when set. It lists each oversized
group once, largest first, with ties ordered by path. It includes only
repository-relative app and library paths. It encodes characters that could
split a Markdown row. `Existing` means the group was at least as large at
the comparison commit. `Blocking` means new or larger, or any finding in
strict mode. An empty table is omitted.

The TypeScript parser checks named, wildcard, type and imported re-exports
in product modules. It also checks library calls to `.listen()`, creation
of workers or WebSocket servers and replies or subscriptions on Node's
`parentPort`. Keep both ends of a worker in its app.
[Process ownership](process-ownership.mjs) checks Node forks, standard input
listeners and process messages, termination signals and exit subscriptions.
Calls to Node's `spawn`, `exec`, `execFile` and their synchronous forms get a
`child-process` finding. The check also recognises Node's `promisify` and counts
a prepared command once at its definition, even when another module runs it.
The app owns the process launch and lifetime. Check its arguments, input and limits.
The manifest check follows common static npm launch commands and executable
paths into library source. It never runs
the commands. A reviewer still needs to trace wrappers,
dynamic service startup and the actual domain boundary. A test may open a
socket. The dependency check blocks product imports of test fixtures.

[Service access](service-access.mjs) checks known Models operations, including
renamed imports. Budget owns the writer, Approver owns the permission handler
and Agent Gateway owns gateway startup and tool dispatch. Calls to the parked
Routine dispatcher still need review. Only the gateway should know the private
permission address. The check flags uses of `MODEL_DECISION_URL` and fetches
through known private URL names outside it.

Only the dispatcher branch in the Ops worker and `dispatcherHandlerNames`
may read `BUDGET_SETTLEMENT_URL`. The latter selects the same subscriptions
for setup, upgrade and dispatch. Only the dispatcher branch registers
`settlementHandler`. Its `settleBudget` reaction sends references to Budget.
Only `listenForSettlement` in `apps/budget/src/settlement.ts` installs
`settlementReceiver`. Production code must never register the isolated
`privateSettlementHandler`, even in the dispatcher branch.
The check recognises the settlement paths `/settle` and `/computer-lost` on
the packaged service and all three development stacks. It flags both paths
on the former Approver addresses even when the caller is Agent Gateway.

Outside the gateway and agent computer, it flags construction of `tools/call`, `tools/list` and
`server/discover` messages. The check follows `toolCallMethod` imported from
`@opencrane/protocol-tools-requests/call`, including aliases and namespace imports.
Receiving or validating a method is allowed.
The separate `mcp-discovery-client` rule tracks calls to the
[remote catalogue client](../../libs/tools/discovery/src/remote.ts) outside
Agent Gateway, even when a saved command supplies the method.
These checks cannot prove a network destination, a caller's identity
or independent deployment. Test the actual Pod routes and refusals separately.

Run `nice -n 10 npm run audit:architecture` to print each outstanding location.
It exits unsuccessfully while any remain. Use the applicable revision of the
[engineering standard](../../docs/process/standards.md#library-packages) when
deciding whether to extract another workspace.

## Guide evidence

`npm run lint:guides` checks every app, library and shared fixture package
in addition to the folder rules. It permits no historical exceptions.
Each needs a technical guide with topics, links to its
neighbours and a command in the run section. Libraries need an example and
links in both directions between the package and its domain. Include one
flowchart with up to eight named boxes. Label solid runtime arrows.
The checker resolves example imports through workspace exports and checks
that the guide uses a real public name. A type cannot act as a runtime value.
It does not run the examples or check their arguments or external packages.
`npm run audit:guides` runs the same complete check during the full inventory.
Inspect the linked code, the retry and failure descriptions and the meaning of
the arrows during review. A code block alone cannot prove the example works.

## Angular and public contracts

`npm run lint:angular` checks Web screens in `features/<domain>`, shared
components in `elements`, component filenames, signal bindings and stores.
The Angular compiler reads inline and external templates. The check flags
writable component state, direct response parsing and state changes in the
template. `lint:web-requests` still checks calls to the backend separately.
Run `npm run audit:angular` for inherited issues. Evaluate the meaning of any
form or selection state when moving it to a store.

`npm run audit:jsdoc` lists missing module and public declaration descriptions.
`npm run audit:implementations` checks all named implementations, including older
helpers. The ordinary `lint:jsdoc` step still checks every reviewed module in full.

## Types and decisions

`lint:style-contracts` reads the proposed tree and the Git comparison tree.
It uses each tree's source, package exports and compiler settings. The scan
covers TypeScript in apps, libraries, tests, infrastructure and scripts.
The root Vitest configuration uses the JavaScript sequencer from the same
revision. Web has separate checks for inferred types in its application and
three test projects. The separate spike projects and upstream ClamAV sources
only receive syntax checks here. They have their own dependency installations.
Inspect a flagged promise, collection or callback at the point that accepted
unvalidated data. Parse it there with the domain validator. A cast cannot
replace that check.

`lint:protocol-types` discovers packages under `libs/protocol` from their
manifests. The closest package must have its own `tsconfig.json` with strict
checking and `noImplicitAny` enabled, directly or by inheritance. Its inputs
must include each TypeScript file in that package, including tests. An outer
project cannot cover an omission. The check runs the explicit contract scan
once for Protocol and the inferred type check once for each project. It
includes new files before staging. Fixture manifests under source or test
directories do not start a separate project.

The literal checks include comparisons, cases, assignments, defaults, schemas
and Angular bindings. They flag decision fields such as `status` in separate
reply types and in `Extract` and `Exclude` filters. A shared value referenced
through `typeof` keeps the type and the runtime check together.

The checks recognise arrays wrapped in `as const` or `satisfies` at a schema
or membership check. They follow named Zod imports and local constant aliases.
They ignore a schema's optional error message.

They follow Angular signal imports, aliases and typed
store fields to check both initial values and writes. In templates they check
direct values given to actions such as `chooseTone` and `start`. Inspect
custom action names, computed values and wrapper functions during review.
Keep visible labels separate from decisions and use independent wire examples
in tests. The syntax check in `typescript.mjs` also checks
named callbacks, control flow and exported types. For both checks a whole
file can carry existing findings once across an import or JSDoc change.
An extracted declaration must match verbatim and have a single destination
within its domain. New and duplicated findings fail. Strict mode lists all
remaining locations. Logs omit the literal values.

## Package tests and independent jobs

`quality:tools` runs the Node test files in this directory. An explicit shell
glob keeps Node test discovery within this project. Separate spike projects
have their own dependencies and test runners. The package selection test
compares the files under `infra/package` with Vitest and the workflow. Only
the live provider journey needs a claimed installation and a supplier account.
The checks job runs host requirements, pinned source comparisons and licence
mutation tests separately. A failed audit or lint command still fails CI,
while independent compiler, test and build steps can report their own results.
