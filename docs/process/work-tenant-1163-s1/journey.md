# Customer sign-in setup

Journey on a fresh dev stack: FAIL.

Exactly one fresh slot-1 package ran. Setup, sign-in, the first owner claim,
refusal of a second claim, the survey and the welcome conversation passed.
The welcome page did not advance by itself. One click on “Check completion”
opened the new-chat link.

The run then stopped at a new harness failure in Models Settings. After selecting
the chat default, the page showed “Chat default saved.” The shared helper waited
for the older sentence “Change recorded. Check chat setup to read its current status.”
and timed out. It never reached the member-chat switch-on click. Chats at
1280 px and 390 px, and live setup-rerun preservation, are NOT RUN.

No helper fix or second installation followed. This was the last authorised
rework round. The PR remains in draft and is not qualified for merge.

## Source and checks

The branch was rebased onto `origin/main` at `50adcd4f0`, which includes the
colleague-management change. The rebase finished. The package README conflict
was resolved and its length check passed. No change was made to
`apps/web/src/app/welcome/welcome-chat.ts`.

The product commit is `dfe123dcf59456d95546445d7cd2cdb4b63c7b7c`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47550234260),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47550227781)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47550230418)
passed for that exact commit. Both approval artifact sets were present and
unexpired. The receipt-only tip was saved before checking out that product commit.

- PASS: setup tests twice, 13 tests per run.
- PASS: token and claim tests twice, 24 tests per run, using the shared test database.
- PASS: workspace, package and dev-stack typechecks; event catalogue; Knip;
  changelog; Markdown; README contracts; recorded whole-stream reads.
- PASS: ESLint on the changed server source. Infrastructure ESLint is NOT RUN:
  the repository configuration ignores those files.
- PASS: public privacy and secret checks before pushing the rebased source.
  Final receipt checks are recorded below.

The changed harness uses the existing page button. It clicks “Check completion”
at five-second intervals, at most twelve times, until the new-chat link appears.
It records when the page needs that click. The automatic re-check defect remains
for the separate bug fix requested by the owner. No access, money or memory
assertion was loosened. This rework added no dependency, event type or product behaviour.

## Admission

Monitoring began at 17:46 UTC on 5 December 2026. Slot 1 was shared with another
worktree. The first quiet period passed while CI was running. A later final
admission check found the slot busy before any claim or package command ran.
The task continued waiting. Slot 1 was claimed at 18:33 UTC after another quiet
period. Admission had 107,860,185,088 free disk bytes and DiskPressure False.
Monitoring and the shared-slot wait lasted about 47 minutes before the claim.
Other tasks' directories were untouched. Slot 2,
its permanent forwarder and Tailscale Serve were untouched.

## Fresh package journey

The single package run started at 18:33 UTC. Teardown finished at 18:42 UTC.

1. `infra/dev-stack/claim.sh --id 1` claimed a new owned slot. Exact-source CI
   approval artifacts were checked again before package preparation.
2. `infra/dev-stack/run.sh package-prepare --id 1` passed. Setup ran in a private
   terminal and printed the claim link and separate token once. The token stayed
   in memory. Production mode, Secure cookies, the organisation and the exact
   HTTPS return address were checked. Private preparation received the values
   file once, with `PACKAGE_VALUES_FILE` unset.
3. `infra/dev-stack/run.sh package-up --id 1 --values "$values_file"` and
   `infra/dev-stack/run.sh package-check --id 1` passed. The package used the free
   stand-in and a local HTTPS fixture.
4. Real sign-in refused another organisation pin at 1280 px and 390 px. Normal
   sign-in passed the Secure and HttpOnly cookie check. The member claimed
   ownership once. A second claim was refused and cleared the token field.
   People and groups confirmed the owner and applied permissions.
5. The shared survey helper completed the survey and approved persona revision 2.
   The browser saved the welcome answer. The page remained on “Checking completion
   of your saved answer…” with “Check completion” visible. The harness clicked it
   once and waited five seconds. The new-chat link appeared and opened the workspace.
6. The browser saved the free provider credential, verified reachability and got
   a model answer in the quoted test. It enabled the selected model and selected
   the chat default. The shared `selectChatDefault()` helper then timed out waiting
   for the older confirmation text. The screenshot shows “Chat default saved.”
   This timeout happened before pausing calls or switching on member chats.
7. Chats at both widths and the setup rerun were NOT RUN. The run stopped at the
   new failure as instructed. No additional package was prepared or installed.
8. Startup output and 21 service logs were saved before teardown. The temporary
   sign-in app was removed from the permitted development organisation.
   `infra/dev-stack/run.sh package-down --id 1` and `infra/dev-stack/down.sh --id 1`
   completed. `infra/dev-stack/status.sh --id 1` reported `free`.

Package-up used the documented local-only
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` switch. This accepts the
known dev-box host protection gap; it does not qualify production host protection.
The fleet marker stayed set. The free stand-in made no paid model call.

## Observed conditions

| Condition | Result |
| --- | --- |
| Exact-source package installation and initial checks | PASS |
| Production sign-in, separate claim link and token printed once | PASS |
| Organisation refusal at 1280 px and 390 px | PASS |
| Secure and HttpOnly session cookie | PASS |
| First owner claim and refused second claim | PASS |
| Survey and approved persona revision 2 | PASS |
| Welcome answer saved; workspace opened after one completion click | PASS |
| Welcome page advances by itself | FAIL |
| Free provider credential, reachability and model answer | PASS |
| Shared helper recognises the chat-default confirmation | FAIL |
| Member chats switched on | NOT RUN |
| Completed chats at 1280 px and 390 px | NOT RUN |
| Setup rerun keeps live conversations and credentials | NOT RUN |
| Owned package teardown and slot release | PASS |

The automatic welcome re-check remains the separate bug requested by the owner.
The remaining harness assumption was that the shared provider helper recognised
its current confirmation text. The screenshot and timeout show that it does not.
This failure does not test whether the later member-chat switch-on works.
No product change was made in response. Further work needs the owner's decision.
External model spending was zero euro cents.

## Evidence

Seven current PNGs were visually checked for private content:

- [Owner claim](screenshots/owner-claimed-1280.png) and
  [second-claim refusal](screenshots/claim-reused-1280.png).
- Organisation refusal at [1280 px](screenshots/wrong-organisation-1280.png) and
  [390 px](screenshots/wrong-organisation-390.png).
- [Approved persona](screenshots/approved-persona-1280.png).
- [Welcome page that needed the completion click](screenshots/completion-needs-click.png).
- [Provider confirmation where the shared helper timed out](screenshots/provider-default-timeout.png).

[Small result summary](result.json). The older survey screenshot remains as history.

Raw logs and the private harness remain outside the repository. Their names are
`admission.log`, `admission-race.log`, `journey-run.log`, `package-prepare.log`,
`package-up.log`, `package-check.log`, `live.log`, `package-down.log`, `down.log`
and `status-after.log`. `private-error.json` records the failed helper location.
Service logs are kept separately. No package `failure.log` was produced. No token, credential,
private path or real email address belongs in this receipt.

## Work log

Rebased onto main and resolved the README conflict. Changed the private harness to
use the completion button with the requested five-second interval and twelve-click
limit. Ran the source checks, waited for CI and the shared slot, then ran one fresh
package. Stopped at the new provider-confirmation timeout, saved logs and released
the slot. Restored the saved receipt-only tip before updating this receipt.

Final receipt checks: PASS for Markdown, public privacy, secret scan and diff whitespace.
