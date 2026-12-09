# Member removal journey

Date: 9 December 2026. Product source: `754656902`. Base source: `890bf852f`.

Journey on a fresh dev stack: **PASS** for member removal at 1280 px and 390 px.
The separate assistant reply failed after the chat was saved; see the notes below.

## What kept the review incomplete

The earlier conversation lifecycle receipt on branch `work/convs-88-s1` records
the same message after retry. Its optional private logs were absent from this box.

Welcome completion gives the member and their personal assistant a `memory_read`
grant for the member's personal Memory scope. The `seed-model-grants` handler
saves both grants. These are current grants, even though the website called them
“older grants”. Creating a chat did not make the grants invalid.

`recordedInputs` reads the exact indexed grant stream, named by
`grantStream('memory_read', memoryScopeId(silo, 'person', memberId))`. It reads
from sequence 1 through the saved position. Inventory preparation has a
**ten-second** deadline and a 10,000-record limit. Removal also prepares its
inventory within ten seconds, before its separate **two-second** write access
check. No whole conversation history is added to either access check.

The read finishes. `includeRecordedGrant` then checks the OpenFGA event receipt
and rejects the resource type because its supported list omitted `memory_read`.
It adds `unsupported_grants`, and `completeGrantInputs` refuses completeness.
The departure reply keeps `permissions.remove` false. Retry reads the same grants
and reaches the same rejection. This failure does not depend on a slow read.

The supported list now includes `memory_read` and `memory_write`. Both use the
existing person and assistant `use` checks, grant receipts, revocation receipts,
index checks and final freshness check. Unknown grant types still block removal.
No deadline changes.

Packaged installs run this same server and welcome grant handler. They are affected
when these grants exist. The live pilot was not inspected or changed. A packaged
journey is **NOT RUN**; the required journey uses a fresh secondary dev stack.

## Tests and checks

The failing-test commit is `c9f476ba4`. All three new cases failed with
`unsupported_grants` before the production change. The chat creator case uses the
real welcome grant handler, creates a chat and checks repeated departure reviews
before removal. Separate cases check Memory read and write grants, missing grant
receipts, an unavailable permissions service and missing revocation receipts.
The existing unknown-grant case now also checks that removal stays disabled.

Three temporary mutations were caught and restored:

- Removing the grant receipt requirement failed both Memory grant cases.
- Treating an unavailable permission answer as a denial failed both Memory cases.
- Accepting the unknown `memory` grant type failed the unsupported-grant check.

The first broader run passed 58 tests and timed out in the existing 500-person
limit test while other checks were running. Both final runs used one worker and
passed all 59 tests. No test timeout was changed.

| Check | Result |
| --- | --- |
| Two affected test suites, final first run | PASS: 59 tests, 165.37 seconds |
| Two affected test suites, final second run | PASS: 59 tests, 133.30 seconds |
| Typecheck | PASS: all workspaces, package and dev stack |
| Event catalogue | PASS: 179 event types agree |
| Knip | PASS: two existing configuration hints |
| Changelog lint | PASS |
| Changed-file ESLint | PASS: no errors or warnings |
| Markdownlint | PASS: 655 files, no issues |
| Whole-stream read check | PASS: no additional reads |
| Public privacy and secret checks | PASS |
| Web tests and build | NOT RUN: no web source changed |

## Fresh installation and browser steps

Slot 1 was claimed at 03:19 UTC after 43 minutes of quiet waiting. Slot 2 is the
live pilot and was excluded. Slot 1 stayed free while one-minute load remained
below 8 for 195 seconds; samples ranged from 2.57 to 7.00. No tests or builds ran
while waiting. The [wait result](quiet-result.json) records the counts and times.

Fresh startup passed in the documented `DEV_OWNER_BOOTSTRAP=0` mode with
`up.sh --fresh --id 1`. This left the installation empty so the browser test person
could claim ownership through the website. Website readiness took 46,770 ms.
`status.sh --id 1` reported the services healthy. The test used real sign-in and
the free model. No paid provider was used; external model spending was zero cents.

1. Signed in as the test Owner and claimed the empty installation through the
   website. The chat context confirmed the `owner` role. Set up the free provider
   through the existing authenticated product commands.
2. At 1280 px, the Owner created an invitation through People & groups. The member
   accepted it, approved a persona and completed welcome through the website.
3. The member created a personal chat and saved its first message. The stronger
   helper then waited for a completed assistant reply and failed: the reply had
   failed. The saved chat and message remained readable. Preserved this failure
   and continued the removal checks against that same chat on the same fresh stack.
4. The Owner opened the removal review. It completed in 2,814 ms, included the
   member's and assistant's Memory grants, and enabled Remove. Removal returned
   HTTP 200. The removed member's chat read returned HTTP 403 and the website
   showed that access was unavailable.
5. At 390 px, the Owner invited the same test account under a new membership.
   The member accepted, completed welcome and saved the first message in a new chat.
6. The review completed and enabled Remove. The first removal returned HTTP 409;
   the website reloaded the review. Reopened the review through the website.
   That review completed in 1,992 ms and removal returned HTTP 200. The removed
   member's chat read returned HTTP 403 and the website showed the refusal.

Each final review reported `complete: true`, no unavailable sections, two sources
for its Memory grant and one retained chat. The [browser result](result.json)
records the measured outcomes. No access check or timeout changed to obtain them.

| Evidence | 1280 px | 390 px |
| --- | --- | --- |
| Invitation created | [Screenshot](invitation-created-1280.png) | [Screenshot](invitation-created-390.png) |
| Welcome complete | [Screenshot](welcome-complete-1280.png) | [Screenshot](welcome-complete-390.png) |
| Chat and first message saved | [Screenshot](chat-created-1280.png) | [Screenshot](chat-created-390.png) |
| Complete removal review | [Screenshot](removal-review-1280.png) | [Screenshot](removal-review-390.png) |
| Member removed | [Screenshot](removed-1280.png) | [Screenshot](removed-390.png) |
| Removed member refused | [Screenshot](removed-member-refused-1280.png) | [Screenshot](removed-member-refused-390.png) |

The initial stronger helper result remains **FAIL**, preserved in
[its result](attempt-1/result.json) and
[reply failure screenshot](attempt-1/chat-reply-failed-1280.png).
Completed assistant replies are not qualified by this removal journey. No reply
code was changed. The later HTTP 409 and completed 1280 px case remain in the
[intermediate result](attempt-1/resume-result.json); the
[reload screenshot](attempt-1/review-changed-390.png) shows the review loading again.

## Logs and cleanup

All fourteen screenshots were saved in this repository receipt before teardown.
Fourteen sanitised service logs were copied out of slot 1 before teardown;
none had to be withheld. Startup and service logs stay in the private task receipt,
with names including `startup.log`, `server.log` and `dispatcher.log`.
No raw logs or private file locations are committed.

Slot 1 was released with `down.sh --id 1` (exit 0). Its final status was `free`.
Slot 2 was not queried or used. Cleanup of the dev stack is **PASS**; this receipt
does not claim that every departure cleanup section was observed complete.

## Code cleanup

The change reuses the existing permission and receipt functions. It renames the
supported resource list to describe what it checks. It adds no production helper,
dependency, event type or database rule. No function needs splitting and no limit is raised.
The shipped-code change is six added plus deleted lines.
