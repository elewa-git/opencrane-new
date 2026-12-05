# Customer sign-in setup

Journey on a fresh dev stack: FAIL.

The single fresh packaged journey passed setup, sign-in, the first owner claim,
refusal of a second claim, the survey and persona approval. It saved the welcome
answer. A direct server read then reported completion, but the browser still
showed “Check completion”. The harness timed out waiting for “Start a new chat”.
Provider setup, chats at both widths and setup rerun preservation remain NOT RUN.
No product bug was demonstrated. The PR remains unqualified for merge.

This was the last authorised rework round. The assumption that failed was that a
resumed welcome page proved the same navigation as a newly saved answer. Further
rework and another packaged journey need an owner decision.

## Source and admission

The tested source commit is `0dc6c3b6c8fed5555b5c7b5570200da7580777a7`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47536743626),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47536738398)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47536741414)
passed for that exact commit. Both approval artifact sets were present and
unexpired before package preparation. No local image approval was substituted.

Fetching main found no change: `origin/main` remained `e8b167718` and was already
an ancestor of this branch. No rebase was needed or left unfinished. The browser
helper change received its own image approvals, so no checkout reset was needed.

Admission checks ran from 15:28 UTC on 5 December 2026. They waited for the other
slot-1 task and for load below six for five continuous minutes before each claim.
The four admission periods totalled about 74 minutes. The final package claim
passed at 17:10 UTC with 112,934,764,544 free disk bytes and DiskPressure False.
Other tasks' directories were untouched. Slot 2, its permanent forwarder and
Tailscale Serve were untouched.

## Dry-run preparation

Dry-run result: PARTIAL. The requested check on the first stack was missed.
Three disposable normal-stack starts were used before the one packaged run:

1. The first start ran the launcher's broad startup journey. Its native logout
   check timed out before the survey dry-run. This launcher choice was my mistake.
   Startup and service logs were saved before teardown.
2. The focused start returned successfully, but the test sign-in account had no
   silo membership. The onboarding read correctly returned 403, so the first
   survey field never appeared. The stack was torn down. This was another setup
   mistake, not evidence of a bad survey selector.
3. The next start used token bootstrap. The browser claimed ownership and the
   onboarding read returned 200. The shared helper completed all survey steps and
   approved persona revision r2. Navigation then reached the saved welcome page.
   The stack was retained while the welcome conversation steps were added.
   A later browser session confirmed the approved persona, completed the saved
   welcome and reached Models Settings. That check passed, but it used resumed
   progress. It did not prove the immediate transition after saving a new answer.

The last normal stack was removed with `down.sh --id 1`; status reported free.
All preparation used the free stand-in. No paid model call was made.

## Single fresh packaged journey

The package run started at 17:10 UTC and teardown finished at 17:19 UTC.
Exactly one packaged journey ran this round, using a new slot-1 namespace.

1. Setup prepared production sign-in for the permitted development organisation
   and exact HTTPS callback. It printed the claim link and token on separate lines
   once. The token stayed in memory and did not enter a URL or saved output.
2. The approved package installed, completed its initial checks and warmed
   sign-in. A local HTTPS fixture forwarded the browser to that package.
3. Real sign-in was refused against a different organisation pin at 1280 px and
   390 px. Normal sign-in passed the current Secure and HttpOnly cookie check.
4. The signed-in member claimed ownership. A second claim was refused and cleared
   the token field. People and groups confirmed the owner and applied permissions.
5. The harness imported `approvePersona()` from the shared browser helper.
   The person-facing survey steps and persona revision r2 approval passed.
6. The browser continued with the assistant and saved a welcome answer. The
   harness's direct read observed `completed`. The captured page still showed
   “Checking completion of your saved answer…” and “Check completion”. The next
   chat link did not appear before the existing browser timeout. The cause of
   this fresh-page transition failure has not been proved.
7. No provider was connected and no chat was sent. Setup was not rerun.
8. Startup output and 21 service logs were saved before teardown. The temporary
   sign-in app was removed from the permitted development organisation.
   Package-down and down completed; slot status reported free.

The package-up command used the documented local-only
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` switch. This accepts the
known dev-box host protection gap; it is not a production host protection PASS.
The fleet marker stayed set. External model spending was zero euro cents.

## Observed conditions

| Condition | Result |
| --- | --- |
| Fresh approved package installation and warm-up | PASS |
| Organisation, exact callback and production settings | PASS |
| Secure and HttpOnly session cookie with the current name | PASS |
| Claim link and separate token printed once | PASS |
| Different organisation pin refused at 1280 px and 390 px | PASS |
| Member claims ownership once | PASS |
| Second claim is refused and clears the token field | PASS |
| Owner and applied permissions shown in People and groups | PASS |
| Survey completed and persona revision r2 approved | PASS |
| Welcome answer saved and direct read reports completion | PASS |
| Newly saved welcome opens a new chat through the UI | FAIL |
| Provider connected for member chats | NOT RUN |
| Chat at 1280 px and 390 px | NOT RUN |
| Rerun preserves live conversations and credentials | NOT RUN |
| Owned package teardown and slot release | PASS |

The previous packaged run stopped at the survey before these new steps.
The earlier forwarder and cookie-name corrections were retained and passed again.
No additional packaged attempt was made after this failure.

## Screenshots and logs

These new PNGs were visually checked for private content:

- [Approved persona at 1280 px](screenshots/approved-persona-1280.png).
- [Welcome page where the packaged run stopped](screenshots/failed-first-owner.png).

The [claim](screenshots/owner-claimed-1280.png),
[second-claim refusal](screenshots/claim-reused-1280.png) and organisation refusals
at [1280 px](screenshots/wrong-organisation-1280.png) and
[390 px](screenshots/wrong-organisation-390.png) were captured again.
The earlier [survey stop](screenshots/welcome-survey-1280.png) remains as history.

[Small result summary](result.json). Raw files remain outside the repository:
`admission.log`, `dryrun-up.log`, `dryrun-browser.log`, `resume-dryrun.log`,
`pending-attempt-resume-dryrun.log`, `package-prepare.log`, `package-up.log`,
`package-check.log`, `live.log`, `private-error.json`, `package-down.log`,
`down.log`, `status-after.log` and service logs. Earlier dry-run startup and
membership failures have separate logs. No package failure.log was produced.

## Source checks and code cleanup

The survey steps moved from `file-sharing-journey.ts` to `browser-persona.ts`.
Both journeys reuse that helper. Its import starts no stack. The file-sharing
journey keeps its screenshot check after approval. No application behaviour,
dependency, event type, whole-stream read or lint limit changed this round.
No assertion was weakened.

- PASS: setup tests twice, 13 tests per run.
- PASS: token and claim tests twice, 24 tests per run.
- PASS: workspace, package and dev-stack typechecks; event catalogue; Knip;
  changelog. Knip reported two existing configuration hints.
- PASS: ESLint on the changed server source. The repository configuration ignores
  the changed infrastructure files, so ESLint on those files is NOT RUN.
- PASS: Markdown, public privacy, secret scan and diff whitespace checks.
- PASS: hosted CI for the tested source, including its web checks.
- Local web build and web tests: NOT RUN as separate gates. The disposable normal
  stack startup built the web app. The earlier 135 package tests and guard-strength
  checks were not repeated this round.
