# My tools on a fresh dev stack

## Style-only review fixes on 1 December 2026

Tested source: `6669ea12ab927e2badc718f27c2f9c86a07b370b`.

The fix was **style-only**. The listed early returns now use braced blocks.
The list tests use named callbacks, separate spy setup statements and a named
URL mapping function before the assertion. The conditions, return values,
fixtures and assertions are unchanged.

The fetch and rebase onto `origin/main` at `47e74f3efc1a94574378748f7e476819fb28f689`
finished without conflicts. The rebase did not change the five files covered by
these findings.

**Journey rerun: NOT RUN**, as requested for this style-only change. The fresh-stack
**PASS** at product commit `28e0a1d2a69b561f119abb891cf3f6e48050a78d` below stands.
No dev stack was claimed and no model calls were made in this fix round.

### Checks for the style-only fix

**PASS:** both runs of all 22 focused tests (17 web tests, two server tests and
three driver tests), typecheck across workspaces, package and dev stack,
changed-file ESLint with no warnings, event catalogue, Knip, changelog lint,
Markdown lint, public privacy scan and secret scan. Knip reported two existing
configuration hints. The web test build reported an existing warning in the
bundled Mermaid library about comparing zero with negative zero.

The focused commands were:

```sh
nice -n 10 npm run test -w apps/web -- --watch=false \
  --include=src/app/settings/my-tools-list.spec.ts \
  --include=src/app/settings/my-tools.spec.ts
PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres \
  nice -n 10 npx vitest run apps/server/test/my-tools.test.ts \
  scripts/my-tools-add-form.test.mjs --maxWorkers=2
```

Both commands passed twice after the style edits. All lint, typecheck and test
commands used `nice -n 10`. A full root suite was **NOT RUN**. CI for the pushed
head is pending. No failing behaviour test was added for these style findings;
the existing assertions were kept and passed unchanged.

## Journey-only run on 1 December 2026: PASS

Tested source: `28e0a1d2a69b561f119abb891cf3f6e48050a78d`.
This run used the corrected driver from the fix round below. No product or driver
change was needed.

The slot and load wait began at 13:55 UTC. Slot 1 was claimed at 14:16 UTC,
after the one-minute load stayed below 6 for five minutes, slot 1 reported free
and no competing journey was detected. Slot 2 was excluded because it holds the
live pilot. All stack commands and browser invocations used `DEV_STACK_ID=1`.

Fresh startup used `infra/dev-stack/up.sh --fresh --id 1`,
`DEV_OWNER_BOOTSTRAP=0` and `DEV_REAL_PROVIDER=0`. Startup, slot status and both
guarded local TLS tool fixtures were **PASS**. The installation claim returned
HTTP 201. All three invitation create calls and all three acceptance calls returned
HTTP 200. The first admin invitation succeeded on its first attempt after the
driver's existing 30-second claim wait.

| Browser step | 1280 px | 390 px |
| --- | --- | --- |
| Open My tools from Settings and see the empty state without entering an ID | [PASS](journey-dec1/empty-1280.png) | [PASS](journey-dec1/empty-390.png) |
| Review the personal-key server | [PASS](journey-dec1/review-personal-1280.png) | [PASS](journey-dec1/review-personal-390.png) |
| See the published personal-key server | [PASS](journey-dec1/published-personal-1280.png) | [PASS](journey-dec1/published-personal-390.png) |
| Recover the disabled Server URL through Add another server and enter the no-key address | [PASS](journey-dec1/no-key-source-1280.png) | [PASS](journey-dec1/no-key-source-390.png) |
| Review the no-key server | [PASS](journey-dec1/review-none-1280.png) | [PASS](journey-dec1/review-none-390.png) |
| See the published no-key server | [PASS](journey-dec1/published-none-1280.png) | [PASS](journey-dec1/published-none-390.png) |
| See Needs your account for the personal tool and Ready for you for the no-key tool | [PASS](journey-dec1/before-connection-1280.png) | [PASS](journey-dec1/before-connection-390.png) |
| Connect and verify a personal key, retaining Needs your account until selection | [PASS](journey-dec1/verified-1280.png) | [PASS](journey-dec1/verified-390.png) |
| Select the verified key and reload My tools with both tools Ready for you | [PASS](journey-dec1/ready-1280.png) | [PASS](journey-dec1/ready-390.png) |
| See Not available to you and An owner or admin can give you access for both tools | [PASS](journey-dec1/refused-1280.png) | [PASS](journey-dec1/refused-390.png) |
| Refuse direct connection reads for both tools with HTTP 403 and access_required | PASS | PASS |

Both widths shared one fresh installation. Personal-server publication was confirmed
at 390 px and checked at 1280 px. No-key publication was confirmed at 1280 px and
checked at 390 px. Before adding the no-key server, the driver restored the earlier
discovery, selected Add another server and asserted that the address was empty.
The no-key address was then editable at both widths. The phone connection was
revoked through My tools before repeating key verification and selection at 1280 px.
The browser checked that pages did not overflow horizontally. The 22 screenshots
mask key inputs and email text; no keys are included in this receipt.

The free model stand-in spent **0 cents**. Real-provider commands and package
installation were **NOT RUN** in this journey-only dev-stack run. The package
fixture limitation recorded below remains outside this run.

Startup, service and browser logs were saved privately before teardown. Raw files
include `startup.log`, `transport.log`, `browser.log`, `service-stage-b-server.log`,
`wait.log`, `status.log` and `down.log`. Raw logs are not committed.
`infra/dev-stack/down.sh --id 1` passed and the final slot-1 status was **free**.

### Checks for this journey-only update

**PASS:** typecheck (workspaces, package and dev stack), three focused driver tests
under Vitest, Markdown lint, event catalogue (175 matching types), Knip, changelog
lint, public privacy scan and secret scan. Knip reported two existing configuration
hints. An initial extra driver-test command used Node's test runner and failed before
running the Vitest tests; the corrected Vitest command passed all three.

Changed-file ESLint and a full root test suite were **NOT RUN**. This update changes
only this receipt and PNG evidence. All lint, typecheck and test commands used
`nice -n 10`.

[CI for the tested head](https://github.com/elewa-git/opencrane-new/actions/runs/46658402752)
was **PASS** for checks, all four test shards and both fixture jobs. CI for the
receipt commit is pending its push.

## Fix round on 1 December 2026

Tested source: `3ddccaf5f035a35438738d1fea2758a63f37c9ea`.

### Disabled Server URL: journey driver mistake

The [earlier failure image](journey2-no-key-form-1280.png) shows the previous
personal server after Check status restored its discovery. It shows Pending review,
the tool inventory and Add another server. The driver kept checking status while
waiting for Server URL to become editable. A status read does not open a new form.

The driver now selects Add another server after restoring the earlier discovery.
The failing driver test was committed before the fix. All three driver tests pass
twice. The added web regression confirms that the restored address stays locked
until Add another server is selected, then submits the new no-key address once.
All 12 tests in that web file pass twice. No application behaviour changed.

### Fresh slot 1 browser attempt: FAIL

The slot and load wait began at 11:34 UTC. Slot 1 was claimed at 13:09 UTC,
after the one-minute load stayed below 6 for five minutes and no other journey
was running. The run used `DEV_STACK_ID=1`, `DEV_OWNER_BOOTSTRAP=0`,
`DEV_REAL_PROVIDER=0`, a fresh dev stack and both guarded TLS tool fixtures.
The free model stand-in spent **0 cents**.

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Open My tools from Settings and see the empty state | [PASS](fix-empty-1280.png) | [PASS](fix-empty-390.png) |
| Discover the personal-key server | NOT RUN | PASS |
| Review and publish the personal-key server | NOT RUN | [FAIL](fix-review-conflict-390.png) |
| Add and publish the no-key server | NOT RUN | NOT RUN |
| Read both member tool statuses | NOT RUN | NOT RUN |
| Verify and select a personal key | NOT RUN | NOT RUN |
| See the no-access message and refuse direct connection reads | NOT RUN | NOT RUN |

Fresh startup, slot status, both TLS fixtures and the installation claim were **PASS**.
All three invitation create calls and all three acceptance calls returned
HTTP 200. The first admin invitation succeeded on its first attempt.

The browser stopped while waiting for the personal account-mode control. The page
showed **Access changed while you were editing**, with Review again. A catalogue
check had been recorded while the driver held local tool choices from an earlier
read. The page refused that stale review; no account-mode control was shown.

The driver now saves the audience first, reloads the current tool list and then
makes its local tool choices. The existing 16 publication and stale-review tests
passed, including refusal when the saved event number changes. The guard is unchanged.
A fresh run of this revised order was **NOT RUN**: the load window reset again
before the original two-hour slot/load window closed.

Startup, service and browser logs were saved before teardown. The private files
include `startup.log`, `service-stage-b-server.log`, `browser-diagnostics.log`,
`wait.log`, `rerun-wait.log` and `review-binding-tests.log`. Teardown passed and slot 1 reported free.

### Package checks

| Step | Verdict |
| --- | --- |
| [Exact-source application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46639520734) | PASS |
| [Exact-source scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46639526958) | PASS |
| Check both runs still have unexpired approval and image artifacts | PASS |
| Fresh package installation and browser checks in this fix round | NOT RUN |

The guarded TLS fixture is connected through the development launcher. The approved
package does not have that connection. Package browser checks need a reachable HTTPS
tool fixture. The earlier package installation results below belong to their stated
source commit and do not qualify this fix round.

### Local gates

**PASS:** changed tests twice, two focused server tests, 16 publication and stale-review
tests, typecheck, event catalogue, Knip, changed-file ESLint, changelog lint,
Markdown lint, public privacy scan and secret scan. Knip returned zero with two
existing configuration hints.

[Source CI](https://github.com/elewa-git/opencrane-new/actions/runs/46639530535)
finished **FAIL**. Its checks job and test shards 2, 3 and 4 passed. Test shard 1
and the browser fixture job failed before their tests ran: downloading the pinned
NATS server returned HTTP 618. The missing test reports followed that setup failure.

## Journey-only run 2

**Fresh slot-1 package and dev-stack journey — PARTIAL.** Tested on 29 November
2026 against product commit `0b3e9fc9b57f8f5744346cfe33df36464364402b`.
The package approvals for that exact commit completed successfully on the matching
source branch. Slot 1 was released and verified free after the package and each
dev-stack attempt.

| Package step | Result |
| --- | --- |
| Fetch exact-source application and scanner approvals | PASS |
| Create private package settings | PASS |
| Install package with `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` | PASS |
| Check package ownership and local forwarder health | PASS |
| Run My tools publication and member browser checks against the package | NOT RUN |
| Remove package and release slot 1 | PASS |

The package server cannot use the local guarded TLS fixture, which is wired into
the dev stack. I used a fresh dev stack to attempt the browser journey so tool
publication could reach the fixture. Raw package logs and the
first package failure file remain in the private task receipt.
The first package preparation refused because the local checkout branch did not
match the branch recorded on the successful approval runs. Preparation passed after
switching to the matching temporary source branch.

| Fresh dev-stack browser step | 1280 px | 390 px |
| --- | --- | --- |
| Fresh startup, slot status and guarded TLS fixtures | PASS | PASS |
| Claim installation and create and accept admin and two member invitations | PASS | PASS |
| Open My tools from Settings and see the empty state | [PASS](journey2-empty-1280.png) | [PASS](journey2-empty-390.png) |
| Review and publish the personal-key tool | [PASS](journey2-review-personal-1280.png) | [PASS](journey2-review-personal-390.png) |
| See the published personal-key tool | [PASS](journey2-published-personal-1280.png) | [PASS](journey2-published-personal-390.png) |
| Review and publish the no-key tool | FAIL, URL stayed disabled after an unknown outcome | NOT RUN |
| See tool statuses as a member | NOT RUN | NOT RUN |
| Verify and select a personal key | NOT RUN | NOT RUN |
| See the no-access message for a member without grants | NOT RUN | NOT RUN |

The personal account-mode control appeared at 390 px, was selected, and the
personal tool was published. The [review screenshot](journey2-review-personal-390.png)
records that result. No product change was needed for the earlier 390 px control
concern.

The no-key tool attempt reached the add form at 1280 px, but the Server URL field
stayed disabled. The page showed **Outcome unknown. Check status to restore your
change.** A retry added status checks before starting another change, but that
state still did not clear. The [failure screenshot](journey2-no-key-form-1280.png)
shows the disabled field and status action. The browser recorded a 503 on the
integration route during the preceding personal-tool add. This run did not establish
whether the no-key failure is a product fault or a transient service failure.

A third fresh run was **NOT RUN**: slot 1 was free, but the five-minute load gate did
not clear with enough time left for startup, browser checks and teardown. Personal
status, key connection and no-access checks remain unverified. Startup, service and
browser logs, including the status response summary, remain private in the task receipt.

## Fresh slot 1 journey rerun 4

**Fresh-stack journey — PARTIAL.** Tested on 27 November 2026 at
`cefefb3503afa7faab71d1c5c610cd49af5a8c21` in slot 1. Each start used
`infra/dev-stack/up.sh --fresh --id 1` with `DEV_OWNER_BOOTSTRAP=0`, the
free model stub and two guarded local TLS tool fixtures.

| Fresh start | Startup and fixtures | Owner claim | First admin invitation |
| --- | --- | --- | --- |
| 04:01 UTC | PASS | PASS, HTTP 201 | NOT RUN |
| 04:10 UTC | PASS | PASS, HTTP 201 | PASS, attempt 1 at 04:14:01.384 UTC returned HTTP 200 |

The first start stopped when the driver made an immediate ownership read
after claiming and received HTTP 503. The driver stopped before sending an
invitation. The next start used the 30-second wait immediately after the
claim. The first invitation succeeded and needed zero retries. The admin
and both members accepted their invitations. All three create calls and
all three acceptance calls returned HTTP 200.

| Browser step | 1280 px | 390 px |
| --- | --- | --- |
| Open My tools from Settings and see the empty list | [PASS](rerun4-empty-1280.png) | [PASS](rerun4-empty-390.png) |
| Discover the personal-key server | NOT RUN | PASS |
| Set the personal-key server's audience | NOT RUN | FAIL |
| Publish the personal-key and no-key servers | NOT RUN | NOT RUN |
| See Needs your account and Ready for you | NOT RUN | NOT RUN |
| Verify and select a personal key, then see Ready for you | NOT RUN | NOT RUN |
| See Not available to you and An owner or admin can give you access for both tools | NOT RUN | NOT RUN |

While setting the personal-key server's audience, the driver timed out
checking whether a status button was enabled after the button had
disappeared. A private check reproduced the race and passed after the driver
checked and clicked the current status button in one browser call.

A fresh run of the corrected driver was **NOT RUN**. Slot 1 reported busy
at 04:31 UTC when the five-minute load check cleared. The slot and load
checks did not clear together again with time for a fresh journey and
teardown within the 90-minute limit. See `follow-up-load-wait.log`.

Startup and service logs were saved before both teardowns. The private
copies include `initial-ownership-startup.log`, `initial-ownership-diagnostics.log`,
`initial-ownership-stage-b-server.log`, `first-browser-diagnostics.log`
and `first-browser-stage-b-server.log`. Slot 1 reported free after each teardown.

### Local checks for rerun 4

**PASS** for 19 focused My tools tests (two server tests and 17 web tests),
typecheck, Knip, event catalogue, Markdown lint and changelog. Private driver checks passed
for the 30-second wait, the invitation retry limit and the disappearing
status button. Full root tests and changed-file ESLint were **NOT RUN**.
This receipt adds Markdown and screenshot evidence.

## Fresh slot 1 journey rerun 3

**Fresh-stack journey — FAIL.** Run on 27 November 2026 at
`b72a50af9d9512506d9a416096dc9b47c4cb841a`. Slot 1 cleared the
five-minute load check after about 58 minutes. Both viewports shared
one fresh installation.

| Shared setup | Verdict |
| --- | --- |
| Start the fresh stack with `DEV_OWNER_BOOTSTRAP=0` and run the slot status check | PASS |
| Start both guarded local TLS tool fixtures | PASS |
| Claim the installation through the API and read back the owner role | PASS |
| Create the admin invitation through the API | FAIL |
| Accept the admin invitation and create and accept both member invitations | NOT RUN |

The claim returned HTTP 201. The ownership API then confirmed the owner role.
The first `POST /api/invitations` returned HTTP 503 at 01:19:36 UTC. The server
logged `Invitation command unavailable` for `member.invited`. The underlying
exception remains unknown.

| Browser step | 1280 px | 390 px |
| --- | --- | --- |
| Open My tools and see the empty list | NOT RUN | NOT RUN |
| Publish the personal-key and no-key tool servers | NOT RUN | NOT RUN |
| See Needs your account and Ready for you | NOT RUN | NOT RUN |
| Verify and select a personal key, then see Ready for you | NOT RUN | NOT RUN |
| See Not available to you and the access message for both tools | NOT RUN | NOT RUN |

No journey screenshots were taken. Startup, service and browser logs were
saved before teardown, including `startup.log`, `service-stage-b-server.log`
and `browser-diagnostics.log`. Slot 1 reported free after teardown.

### Previous ownership migration failure

Rerun 2 stopped before the desktop browser started. The exact error lines in
`rerun2-service-last-error.log` are:

```text
Error: Command failed: /usr/bin/node --experimental-strip-types infra/dev-stack/owner-bootstrap.ts
Error: Ownership migration conflicted after five attempts
```

The default development startup path can abort on current `main`
(`8b5e2dec7`). The relevant bootstrap and migration code is identical.
The focused migration test forces an unrelated write before each of the
five ownership appends and confirms that seeding aborts. The private trace
records the exhausted attempts without identifying the competing writes.
A fresh default-mode startup on `main` was **NOT RUN**.

The public package chart selects token-based owner claim and skips the
automatic development-owner bootstrap call. A pilot reinstall was
**NOT RUN**.

### Local checks

**PASS** for three focused ownership migration tests, two focused claim and
invitation tests, typecheck, Markdown lint, Knip, event catalogue,
whole-stream reads and changelog. A separate disposable fixture also passed:
with the owner permissions applied, a token-claimed owner could invite an
admin. The live HTTP 503 remains unexplained. Full root tests and changed-file
ESLint were **NOT RUN**.

## Fresh slot 1 journey rerun 2

**Fresh-stack journey — PARTIAL.** Tested on 26 November 2026 at
`2e1827dbd06f2100ef042cdd455daa5e48b9bf73`.

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Start a fresh stack and its two local TLS fixtures | FAIL | PASS |
| Create and accept the admin and two member invitations through the API | NOT RUN | PASS |
| Open My tools from Settings and see the empty list | NOT RUN | [PASS](rerun2-empty-390.png) |
| Discover the personal-key server | NOT RUN | PASS |
| Review the tool modes and audience | NOT RUN | FAIL |
| Publish both tool servers | NOT RUN | NOT RUN |
| See Needs your account and Ready for you | NOT RUN | NOT RUN |
| Verify and select a key, then see Ready for you | NOT RUN | NOT RUN |
| See Not available to you and the access message for both tools | NOT RUN | NOT RUN |

The desktop attempt stopped in the development owner bootstrap after five
ownership migration conflicts. In the phone attempt, the admin and both
members signed in with separate fixture accounts. All six calls to create and
accept the invitations returned HTTP 200. The admin discovered the personal-key
server before the driver stalled on a visually clipped radio input. The driver
now clicks the visible mode label, as the existing integration screen checks do.

The corrected browser run is **NOT RUN**. A later retry reached four and a half
minutes of the required five-minute load window before another job took slot 1.
The wait ended before the slot and load checks cleared again, leaving too
little time for another fresh run within the 90-minute limit.

Local checks passed for 155 focused My tools and connection-selection tests,
typecheck, changed-file ESLint, Markdown lint, Knip, event catalogue,
whole-stream reads and changelog.

Startup, service and browser logs were saved before teardown, including
`startup.log`, `service-last-error.log`, `service-stage-b-server.log` and
`browser-diagnostics.log`. Slot 1 reported free after teardown.

## Fresh slot 1 rerun

**Fresh-stack journey — FAIL.** Run on 26 November 2026 at
`f0deaa22d3bc6161cbd15725e7bbc84eb3e35005`.

| Step | Verdict |
| --- | --- |
| Fresh startup and both local HTTPS fixtures ready | PASS |
| Admin accepts the fixture invitation | PASS |
| Admin opens the People page to invite the test member | FAIL |
| Admin adds and publishes the personal-key and no-key servers | NOT RUN |
| Member sees both statuses at 1280 px and 390 px | NOT RUN |
| Member selects a personal key and sees Ready for you | NOT RUN |
| Member without grants sees Not available to you at both widths | NOT RUN |

Invitation acceptance returned HTTP 200 at 18:53:12 UTC. The People page's
members directory read returned HTTP 403 one second later. The page only shows
**Invite people** when that read grants permission, so the browser timed out
waiting for the button. The exact reason for the directory refusal is unknown.
The run ended before any tool was added or any screenshot was taken.

Startup and service logs were saved before teardown. The private copies include
`startup.log`, `service-stage-b-server.log` and `browser-diagnostics.log`.
Slot 1 was stopped and reported free.

## Previous fresh-stack attempts

Tested source commit: `9306fee13db8be1b98b7493303a5822fb0823fba`.

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Member opens My tools from Settings and sees the empty list | [PASS](empty-1280.png) | [PASS](empty-390.png) |
| Member sees the name and status of each published tool | NOT RUN | NOT RUN |
| Member selects their own key and sees Ready for you | NOT RUN | NOT RUN |
| Member without grants sees Not available to you | NOT RUN | NOT RUN |

### What happened

1. Fresh slot 1 startup and the local HTTPS fixtures passed. The built-in
   approval demo was deferred so the register started empty. The member's
   empty-state screenshots were saved at both widths.
2. The first browser run stopped at the admin's Add link. The driver used an
   earlier label. After that was corrected, the next run reached tool discovery.
   It stopped at a second outdated selector for the Allow automatically radio.
3. The third fresh run stopped while the member without grants opened the
   invitation sign-in page. The one-minute host load was above 20 when checked.
   The driver was changed to wait for startup load to settle before the browser
   steps and check the second member after key selection.
4. The fourth attempt was NOT RUN. Slot 1 did not become available with a
   full five minutes of one-minute load below 6 before the two-hour window
   ended. Setup stopped before claiming a slot.

Each claimed stack was stopped and slot 1 reported free. Startup and service
logs were saved before teardown. The private copies include `startup.log`,
`service-stage-b-server.log` and `browser-diagnostics.log`.
The pilot stack was left alone.
