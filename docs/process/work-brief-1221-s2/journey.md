# Gateway web access receipt

## Journey-only run 3 after round two fixes

Journey on a fresh dev stack: FAIL

Date: 1 December 2026. Fresh packaged installation in secondary slot 1.
Product revision: `2ec7ee47986da0dc1afabe15f05ca29d252c134c`.
Application approval `46638742096` and scanner approval `46638748185` still had
unexpired artifacts. The receipt-only tip was backed up, the approved product
revision was checked out for installation, and the tip was restored afterwards.
No product code changed in this run.

**PASS:** slot 1 was free, its package namespace was absent and the 1-minute
load stayed below 6 from **14:43:24 to 14:48:24 UTC**, checked every 30 seconds.
The five-minute gate passed before claiming slot 1. Slot 2 was the live pilot
and was excluded from the wait; no command targeted it or the owner stack.
Package preparation, secret preparation, installation and ownership checks passed.
Installer readiness did not establish that computers could start.

**FAIL:** both the owner and member computer pods repeatedly exited. Their
available logs report `EEXIST` in `recordSupervisorLaunch` while exclusively
creating the supervisor identity file. The initiating failure was not established;
this repeated error alone does not establish its cause. No pod, image or product
configuration was patched to get around the failure.

At both widths, the member submitted `fetch https://example.com and summarise it`
with an empty domain list. Each attempt remained at **“Starting your computer…
Your message is saved and will run when it is ready.”** after about one minute.
Neither produced an answer. The desktop Session panel showed Activity **0**.

| Required live step at 1280 and 390 px | Verdict | Observed result |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | PASS | Approved package installed; ownership checked |
| Fetch and summarise example.com with no domain list | FAIL | Both submitted messages waited for the failing computer |
| See the gateway request in Activity | NOT RUN | No shell or gateway call occurred; desktop Activity remained empty |
| Save an admin domain list that excludes example.com | PASS | Saved `other.example.org`, reloaded and captured both widths |
| Repeat the request and read the assistant's refusal | NOT RUN | Computer startup blocked assistant execution |
| Ask what the assistant can do and read its gateway explanation | NOT RUN | Computer startup blocked assistant execution |

The fresh empty list was checked at both widths. The admin then saved and
reloaded the restricted list, and subsequently cleared it through the settings
screen before the direct fetch attempts. The settings change passes; it does
not qualify gateway enforcement or an assistant explanation.

The welcome runner also timed out after its unchanged 300-second wait while the
page showed “Checking completion of your saved answer…”. A separate read-only
page load showed welcome complete. The later direct fetch attempts continued
from that saved state, without repeating the welcome answer. The first direct
runner used a button selector for New session, which is a link; this private
runner error prevented its mobile submission. A separate mobile attempt used
the existing keyboard action and submitted once. These runner failures are
recorded separately from the failed computer startup.

Real-model spend: **1 euro cent**, with **0 euro cents reserved**, measured from
the fresh installation's starting budget through the final spending read.
Provider verification and persona setup used the real provider. The settings,
invitation and survey-input checks required no model call. No stand-in answer
was substituted for the required assistant behaviour, which could not run.
For real-provider secret preparation, installation and browser commands only,
`OPENCRANE_FLEET_TASK` was unset under the owner's standing authorisation.
Package installation used the documented host exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`; no host settings changed.

[Small installation and result record](journey3-result.json).

| Capture | 1280 px | 390 px |
| --- | --- | --- |
| Fresh empty domain list | [PNG](journey3-settings-unrestricted-1280.png) | [PNG](journey3-settings-unrestricted-390.png) |
| Saved restricted list after reload | [PNG](journey3-settings-restricted-1280.png) | [PNG](journey3-settings-restricted-390.png) |
| Actual fetch waiting for the computer | [PNG](journey3-direct-fetch-1280.png) | [PNG](journey3-direct-fetch-390.png) |
| Welcome completion notice stalled | [PNG](journey3-failed-journey-1280.png) | [PNG](journey3-failed-journey-390.png) |

[Welcome complete after reload](journey3-welcome-observed-1280.png).
Startup and service logs were saved before teardown. Raw records stay outside
the repository: `package-up.log`, `computer-startup.log`,
`member-computer-first.log`, `web-journey-result.json`, `direct-fetch-result.json`,
`direct-fetch-mobile-result.json`, `spending-final.json` and the 24 separate
sanitised service logs recorded by `log-capture-final.log`.

**PASS:** startup and service logs saved before teardown; package removal and
slot teardown completed. The package namespace is absent, the owned forwarder
was stopped and slot 1 reports `free`.

Own checks: **PASS** full typecheck (506.29 s), event catalogue (176 types),
Knip (two existing configuration hints), changelog and Markdown (626 files).
All ran under `nice -n 10`. Changed-code ESLint and new tests are **NOT RUN**:
this run changes only receipts and screenshots. Earlier product checks remain
recorded below. Public privacy and staged secret scans are **PASS**.
The required journey remains failed and the PR remains draft.

## Earlier approval wait

**Run 3 — NOT RUN.** The package source fix passed both exact-source approval
workflows and hosted CI. This run then waited for slot 1 from **11:39 to 13:39 UTC**.
The slot was occupied or its status was unavailable during part of that wait.
When the slot was free, the 1-minute load never stayed below 6 for the required
five minutes. The longest observed qualifying period was **269 seconds**.
The full two-hour limit expired without a qualifying window. No slot was claimed
and no package was installed. No other stack was stopped or changed.

| Required live step at 1280 and 390 px | Verdict | Reason |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | NOT RUN | The two-hour slot and load wait expired |
| Fetch and summarise example.com with no domain list | NOT RUN | No package was installed |
| See the gateway request in Activity | NOT RUN | No package was installed |
| Save an admin domain list that excludes example.com | NOT RUN | No package was installed |
| Repeat the request and read the assistant's refusal | NOT RUN | No package was installed |
| Ask what the assistant can do and read its gateway explanation | NOT RUN | No package was installed |

Real-model spend: **0 euro cents**. No real-provider package command ran, so the
fleet-marker exception was not used. No package-up command ran, so the development
host-risk exception was not used. The required fresh journey remains outstanding
before merge. The PR remains draft.

[Small wait result](round2-wait.json). The raw observations remain outside the
repository in `slot-wait.log`. The approved product revision is
`2ec7ee47986da0dc1afabe15f05ca29d252c134c`. A later packaged run needs that revision
and approval artifacts that have not expired; those artifacts are retained for one day.

## Earlier fresh-install attempts

**Run 1 — NOT RUN.** The first build stopped at the fleet provider guard. For
the fixes below, the owner requested a separate fresh journey. No secondary slot
was claimed and no package was installed during those fixes. The image checks use
disposable Docker containers and a local model stand-in; they are not
fresh-install evidence.

| Required live step | Verdict | Reason |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | NOT RUN | Separate journey requested |
| Fetch and summarise example.com with no domain list | NOT RUN | No live assistant journey |
| See that request in Activity at both widths | NOT RUN | No live assistant journey |
| Exclude example.com, repeat the request and read the assistant’s explanation | NOT RUN | No live assistant journey |

Real-model spend: **0 euro cents**. The standing allowance was not used.

**Run 2 — NOT RUN.** Slot 1 became free and the load stayed below 6 for five
minutes. The slot was claimed, but no package was installed. The exact product
commit, `365069b744f5edfa5fb3e5aa9745a5ec27b2db06`, had no package approval runs,
so the application and scanner approval workflows were dispatched for that
commit on a temporary branch. Scanner approval run `46288234762` passed.
Application approval run `46288231858` failed three image/source consistency
tests: the application's reviewed helper hashes were stale for
`codex-config.ts` and `environment-tools.md`. The computer image was already current,
as the round two checks below confirmed. The package gate refused the image.
The slot claim was released without starting a stack.

| Required live step | Verdict | Reason |
| --- | --- | --- |
| Fresh packaged installation in slot 1 | NOT RUN | Application image approval failed source consistency checks |
| Fetch and summarise example.com with no domain list | NOT RUN | No package was installed |
| See that request in Activity at both widths | NOT RUN | No package was installed |
| Exclude example.com, repeat the request and read the assistant’s explanation | NOT RUN | No package was installed |
| Explain gateway web access at both widths | NOT RUN | No package was installed |

Real-model spend: **0 euro cents**. No real-provider package command ran, so the
fleet marker was not unset. The fresh-install journey remains required before merge.

Run 2 checks on 29 November 2026:

- **PASS:** slot 1 was free and the 1-minute load stayed below 6 for five minutes
  before the claim.
- **PASS:** scanner package approval, workflow run `46288234762`.
- **FAIL:** application package approval, workflow run `46288231858`; three
  image/source consistency tests failed.
- **NOT RUN:** package installation and all browser journey steps.
- **PASS:** workspace, package and dev-stack typecheck.
- **PASS:** `check:events`, 176 event types.
- **PASS:** Knip, with two existing configuration hints.
- **PASS:** changelog lint.
- **PASS:** Markdownlint, 625 files.

## Source and image

The computer image was built from source commit
`8feb078289279dd3197000c597af0ab2d3f260c9`. Its digest is
`sha256:c453cc9834218725d939c992dd7089f5692042a6676bd9c40c83a8ad88fce0f3`.
The image label and every installed computer source hash match that revision.
The template, package manifest, licence inventory and image evidence all name this
digest. The gateway also checks the saved turn mode before issuing a web pass and
before admitting a connection.

**PASS:** the image contains the command and the expected source. All 394 licence
entries passed: application packages use OSI-approved licences and the operating
system uses Debian main packages. All 104 required notice files are installed.
No runtime dependency was added.

**PASS:** both native computer tests passed twice on this image. They check model
request instructions and a real shell file exchange while direct shell sockets
remain blocked. They use a local stand-in model, not a paid provider.

**Earlier check on the previous image, PASS:** a disposable container started with
a read-only root and the
writable mounts from the packaged template. User 1001 could write and remove a
request in the new folder. The container was removed after copying its startup log.
This does not replace a fresh packaged installation.

## Settings screens with test responses

**PASS:** the production web build was opened in Playwright at both widths, using
test API responses. The screen loaded an empty domain list, saved
`other.example.org`, then cleared the list. It showed that an empty list allows
every domain. Neither width had horizontal overflow.

These are screen checks with test responses, not screenshots from a fresh install.
They predate the button-height fix. The current accessible refresh test passed
twice, but these captures do not qualify the updated screens, a real model’s answer
or a live gateway refusal.

| Setting | 1280 px | 390 px |
| --- | --- | --- |
| Empty list | [PNG](settings-unrestricted-1280.png) | [PNG](settings-unrestricted-390.png) |
| Restricted list | [PNG](settings-restricted-1280.png) | [PNG](settings-restricted-390.png) |

[Small screen result](settings-results.json).

## Own checks

These are the builder’s own checks.

| Check | Result |
| --- | --- |
| Focused tests | PASS: 797 tests in 14 files, twice |
| Full web suite | PASS: 1,701 tests in 94 files |
| Changed web tests | PASS: 63 tests in 2 files, twice |
| Native computer tests | PASS: 2 tests, twice |
| Web typecheck after the final settings change | PASS |
| Full workspace typecheck | PASS |
| Computer typecheck after the last source change | PASS |
| Event catalogue and schemas | PASS: 176 event types |
| Whole-stream read check | PASS: two superseded reads removed |
| Knip | PASS; two existing configuration hints |
| Package licences and source hashes | PASS |
| Changed-file ESLint | PASS |
| Changelog and README checks | PASS |
| Markdown | PASS |
| Production web build | PASS; existing CSS and dependency warnings |

Hosted CI and both package approvals pass for product revision `2ec7ee479`.
The latest fresh packaged journey is FAIL, as recorded above; the earlier wait was NOT RUN.

## Earlier failures and corrections

- The first event test failed because the organisation domain-setting event did
  not exist. It was committed before implementation.
- The old test computer could not start current source because its event package
  lacked the `memory-text` export. Its logs were copied before removal. A compatible
  image passed the native file-exchange and socket-refusal check.
- A completed file request was processed twice when its removal triggered a file
  watcher notification. The exchange test failed first; handling that notification
  fixed the cause.
- The old gateway route-count assertion expected eight routes. The new capability
  endpoint adds a ninth. The assertion now checks that endpoint’s path, audience
  and private backend too.
- The existing integration-search test counted every request. The Web access panel
  adds its own read, so the assertion now counts integration-list reads specifically.
- An existing workspace download test exceeded its unchanged five-second limit in
  the first full web run. Host load was above 30. Its timeout was left unchanged.
  A later full run with one worker and no other heavy check from this task
  passed all 1,701 tests, with unchanged timeouts. An intervening full run had
  passed 1,698 tests and timed out on the unchanged long-reply rendering test.
- A new diagnostic test first showed that the computer lost a nested network error
  code. The structured log now keeps bounded cause types and codes while omitting
  private error messages. That test passed twice after the fix.
- The TLS test gateway left its paired sockets open after a reply. All assertions
  passed but Vitest reported an unhandled `EPIPE`. The fixture now closes both
  sockets when either side closes or fails. A slow-page check also confirms that
  cancellation interrupts a response after its headers arrive.
- Two settings tests showed that failed reads and saves lost their diagnostic
  cause. The screen now logs only a fixed cause category or HTTP status. A failed
  save still requires reloading the saved list before another edit.
- The packaged template lacked writable storage for the new request folder. A
  test failed first against the read-only root setting. The template now mounts
  a small temporary volume there.

The two authorisation checks were also removed temporarily, one at a time.
Removing the domain check made the excluded-domain test fail with an allowed
connection. Removing the admin check made the settings test fail. Both checks were
restored before the normal gate runs. Adding an authorisation header to the website
request also made the credential-isolation assertion fail. That mutation was
restored too; no real credentials were used.

Raw logs and image-build captures remain outside the repository. Their filenames include
`native-startup.log`, `domain-mutation.log`, `admin-mutation.log`,
`header-mutation.log`, `changed-tests-initial.log`, `web-tests-final.log`,
`read-only-startup.log` and `computer-build-release.log`.

## Code cleanup

The shared domain schema validates events, API requests and the settings form.
The gateway owns capability issuance and admission together. Small transport,
file-exchange and turn-access functions keep those jobs separate. Cancelling a
turn reuses the existing access-removal path.

The superseded three-grant write API and its two whole-stream reads were removed.
Historical event readers remain so old data can still be replayed. Error records
keep bounded cause types and codes without private messages. No size limit was
raised and no runtime package was added.

The change has 1,035 added plus deleted shipped lines, counted from the branch’s
merge base. This includes runtime prompts, the Dockerfile, the writable-volume
configuration and package pins. Tests, READMEs and this receipt are excluded.

## Round one fixes

Date: 29 November 2026. The branch was rebased onto `7b971a0c7`; the rebase
finished without conflicts. The three reported tests first failed locally for
the same reasons as hosted CI: two expected values and two undersized buttons.

- The volume test now checks the complete list of memory volumes and their exact
  limits. Private, Codex, control and desktop storage remain 16 MiB each. The
  separate web exchange remains 8 MiB. No private-memory limit changed.
- The resume test now supplies the conversation id when building the expected
  Memory-free instructions. It still requires the earlier persistent thread.
  Private turns still open separate temporary threads and never resume that work.
- The Web access buttons were 36.5 px high. They now use the existing primary and
  secondary button styles, which require at least 44 px. The browser assertion
  still checks every visible button and link.
- Two new tests exposed private web access: the bridge used a private grant,
  and the gateway issued a pass and admitted CONNECT for a restricted turn.
  Both tests failed before implementation and were committed in `3ee088a13`.
  The bridge now uses the
  existing private-caller check. Pass issuance and CONNECT share a check of the
  saved turn mode, including when the organisation allows every domain.
- The hosted dependency check also found a cycle between the decision service
  and the new egress module. The local check reproduced it. The egress module now
  owns its input type, and the decision service extends that type.

An early typecheck found an unparsed event payload. The fix reuses the existing
event-data reader. One integrations run then failed before the browser assertions:
Angular compilation exceeded the unchanged 60-second startup limit while this
task ran several heavy checks together. The later integrations runs use one
Angular worker and run without other heavy checks from this task. No timeout,
retry or assertion was changed to hide that failure.

Journey on a fresh dev stack: NOT RUN. The owner requested a separate journey run.
No secondary slot was claimed. Real-model spend for these fixes: 0 euro cents.
The earlier screenshots and image checks do not qualify the changed source.

| Own check for these fixes | Result |
| --- | --- |
| Private-turn and gateway files | PASS: 162 tests in six files, twice; 515.58 s and 377.91 s |
| Complete integrations file | PASS: 97 tests, twice; 330.55 s and 337.16 s |
| Web access component | PASS: four tests, twice |
| Web exchange after extracting its setup from the proxy function | PASS: four tests, twice again |
| Rebuilt image, native computer and volume tests | PASS: eight tests, twice; 32.33 s and 33.26 s |
| Rebuilt image contents and licence checks | PASS: 394 components and 104 notice files; unchanged inventory |
| Package source/image check after updating the pins | PASS |
| Source-permissions Docker fixture | PASS: one test, twice; 12.37 s and 4.30 s |
| Typecheck, including package and dev-stack code | PASS |
| Event catalogue | PASS: 176 types |
| Knip | PASS; two existing configuration hints |
| Changed-file ESLint | PASS; no warnings |
| Dependency rules and baseline | PASS |
| Whole-stream reads, README rules and lint debt | PASS |
| Markdown and changelog | PASS |
| Production web build | PASS; existing CSS-size and dependency warnings |
| Public privacy and secret scan | PASS |
| Hosted CI for the pushed revision | Pending; the PR comment records the later result |

All test, lint, build and typecheck commands used `nice -n 10`. Database tests used
the shared disposable PostgreSQL service. No full root suite was run locally.
Raw logs remain outside the repository. They include `brief-1221-round1-red.log`,
`brief-1221-round1-private-red.log`, `integrations-green1.log`,
`changed-green2.log`, `integrations-isolated1.log`, `integrations-isolated2.log`
and `typecheck.log`.

The final cleanup moves optional web-service setup into a small named function.
The existing proxy function is the same length as before the private-web fix.
The four file-exchange tests were already green before this move and passed twice
after it. The computer typecheck and proxy ESLint check also passed again.

Hosted run `46278688476` then failed the package licence check because the pinned
computer image predated the private-web source changes. The local check failed
for the same reason. The image was rebuilt from `8feb078289279dd3197000c597af0ab2d3f260c9`,
and its source label, installed files and licences passed. All 394 reviewed
components are identical to the previous inventory. The image pins and source
hashes were updated only after those checks. No licence or source check was changed.

The eight native and volume tests passed twice on the new image. These checks use
the local model stand-in and do not start a shared stack. Their raw logs are
`computer-build.log`, `package-licences-red.log`, `image-native1.log` and
`image-native2.log`.

Hosted run `46280754628` reached the source-permissions fixture and failed because
the fixture did not create `opencrane-web.py`. The production Dockerfile now makes
that file executable. The same test failed locally before the fix. Test commit
`0f0067d0a` first added checks for the command link and executable access. The
fixture then gained the missing file with the same private permissions as its
other source files. It still runs the real Dockerfile permission commands and
checks every source file as UID 1000 with a read-only root. Both complete runs pass.

The dev-stack typecheck passes. ESLint also passes with no warnings, using the
dev-stack TypeScript settings explicitly because the root ESLint command excludes
infrastructure files. No repository lint setting changed. This fix changes only
the test fixture; the checked computer image and its source hashes are unchanged.
Raw logs include `source-permissions-red.log`, `source-permissions-final1.log`
and `source-permissions-final2.log`.

## Round two package checks

Date: 1 December 2026. The rebase onto `f29cb5d1a` finished without conflicts.
Application approval run `46288231858` failed three existing checks: the native
helper files in the application image differed from their reviewed hashes, and
the source checks rejected `codex-config.ts` and `environment-tools.md`.
The four source-review tests were run before changing the records. Both source
mismatches failed locally with the same actual and expected hashes as hosted CI.
The existing tests already cover these findings; no assertion needs changing.
Raw failing output is kept in `application-red-hosted.log` and `source-red.log`.

The released computer image already contains the current source. Its installed
source check passes against this checkout, as does the package licence check.
Its template, package pin, licence inventory and image evidence all agree.
The stale record was the application's native helper inventory.

The two reviewed helper hashes now match `codex-config.ts` and
`environment-tools.md`. The existing source-review tests failed locally before
the fix, and that failing evidence was committed first in `7f26bb465`.
The complete image-layer test then reproduced exactly the three hosted failures
with the old record. With the corrected record, all 23 tests passed twice,
in 368.533 s and 400.986 s. No assertion or approval rule changed.

The computer image did not need another rebuild. Its installed source matches
this checkout. Its template, package pin, licence record and image evidence all
agree on `sha256:c453cc9834218725d939c992dd7089f5692042a6676bd9c40c83a8ad88fce0f3`.
All 394 reviewed computer components pass the package licence check.
The application image was rebuilt and approved by CI for product revision
`2ec7ee47986da0dc1afabe15f05ca29d252c134c`.

- **PASS:** application approval run `46638742096`.
- **PASS:** scanner approval run `46638748185`.
- **PASS:** hosted CI, including `ci-ok`, run `46638705435`, attempt 2.
- **PASS:** four source-review tests twice and 14 native-source tests twice.
- **PASS:** all 23 image-layer tests twice, computer contents and package licences.
- **PASS:** full typecheck, including package and dev-stack code.
- **PASS:** event catalogue, 176 types; Knip, with two existing configuration hints.
- **PASS:** changelog and Markdown checks on the product revision.
- **NOT RUN:** changed-file ESLint; this round changes only JSON and Markdown.
  Hosted full lint passed for the complete branch.

The first hosted checks job stopped when GitHub returned HTTP 618 for the pinned
link checker. A fresh download passed its unchanged checksum. The unchanged
checks job was then rerun and passed. All four test shards and both fixture jobs
passed. The original failure remains recorded in `ci-checks-download-618.log`.

The product fix updates only the two stale recorded hashes. The release note
describes the successful approval.
It reuses the existing checks and adds no runtime dependency or function.
The slice has 1,035 added plus deleted shipped lines, measured from its merge
base `f29cb5d1a`. This fix accounts for four changed product-record lines.

Raw logs remain outside the repository. They include `application-red-hosted.log`,
`source-red.log`, `image-layers-red.log`, `image-layers-green1.log`,
`image-layers-green2.log`, `typecheck.log`, `native-source1.log` and
`native-source2.log`. The small check summary is in `round2-checks.json`.

Final receipt Markdown check: PASS, 626 files.
