# Customer sign-in setup

Journey on a fresh dev stack: PASS.

One fresh slot-1 package completed setup, sign-in, the first owner claim, refusal
of a second claim, the welcome survey and persona approval. The member connected
the free stand-in provider and completed chats at 1280 px and 390 px. Setup ran
again without changing credentials, the token hash or either saved conversation.
The same member reopened both conversations and read the saved prompts and replies.

The welcome page needed two clicks on “Check completion”, five seconds apart.
Automatic welcome completion remains the separate bug #1267. This run used the
owner-authorised completion button. No later harness failure occurred. There was
no continuation retry, second package or reinstall.

## Source and checks

`git fetch origin` found main unchanged at `50adcd4f0`. That commit was already
included, so no new rebase was needed. No rebase is left in progress.

The tested source is `26f64908ac692e1f599ead4d860fb9efa211304f`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47558846284),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47558841279)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47558843933)
passed for that exact commit. All four approval artifacts were present and
unexpired before package preparation. The final commit records evidence only.

The shared `selectChatDefault()` helper now waits for “Chat default saved.”
The regression fixture first reproduced the timeout on the old sentence. That
failing test was committed before the helper fix. The packaged provider journey
and this customer-setup journey both call the shared helper and use the current
Models page. The product uses the new sentence for a saved chat default; other
provider changes still use their existing confirmation. No product behaviour,
access check, money check, memory check or assertion was weakened.

- PASS: provider Settings and pilot-browser tests twice, 10 tests per run.
- PASS: workspace, package and dev-stack typechecks.
- PASS: event catalogue, 179 event types; Knip; changelog; Markdown.
- NOT RUN: ESLint rules on the changed infrastructure files. The requested
  command ran, but the repository configuration ignores both files.
- PASS: public privacy, secret scan and diff whitespace before the source push.
  Final receipt checks are recorded below.

The small helper change was checked against the engineering cleanup table.
It keeps one shared confirmation check, changes no timeout and adds no dependency.
The existing release note records the functional outcome.

## Admission

Monitoring began at 19:17 UTC on 5 December 2026. Slot 1 stayed free while CI
ran. Several load readings at or above 6 reset the five-minute quiet period.
The final admission check passed at 19:45 UTC with 28 consecutive quiet samples,
105,713,754,112 free disk bytes and DiskPressure False. The wait lasted about
28 minutes. No other task's directory was changed. Slot 2 is the live pilot and
was excluded from admission. Its files, forwarder and Tailscale Serve were untouched.

## Fresh package journey

The only package run started at 19:45 UTC on 5 December 2026. Teardown finished
at 19:55 UTC.

1. `infra/dev-stack/claim.sh --id 1` claimed an owned secondary slot. Exact-source
   CI and both approval artifact sets were checked again before preparation.
2. `infra/dev-stack/run.sh package-prepare --id 1` passed. Setup ran in a private
   terminal and printed the HTTPS claim link and separate token once. The token
   stayed in memory. Production mode, Secure cookies, the selected organisation
   and the exact HTTPS return address passed their checks. Private preparation
   received the values filename once, with `PACKAGE_VALUES_FILE` unset.
3. `infra/dev-stack/run.sh package-up --id 1 --values "$values_file"` and
   `infra/dev-stack/run.sh package-check --id 1` passed. The package used a local
   HTTPS fixture and the free stand-in model.
4. Real sign-in refused another organisation pin at 1280 px and 390 px. Normal
   sign-in passed the Secure and HttpOnly cookie checks. The member claimed
   ownership once. A second claim was refused and cleared the token field.
   People and groups confirmed the owner and applied permissions.
5. The shared survey helper completed the survey and approved persona revision 2.
   The browser saved the welcome answer. The page offered “Check completion”.
   The harness clicked it twice, five seconds apart, then followed the new-chat
   link into the workspace.
6. In Models Settings, the member saved the stand-in credential, verified
   reachability, accepted the quoted test and got a model answer. The member
   enabled the free model and selected the chat default. The corrected shared
   helper recognised “Chat default saved.” Calls were paused and member chats
   were switched on through the page controls.
7. At 1280 px, the member sent a message and received the completed reply
   “Hello from your computer.” The member repeated this in a new chat at 390 px.
   Both pages contained saved conversation ids and showed Done.
8. Setup ran again on the same installation. It reported unchanged credentials
   and printed neither a claim link nor a token. Checks confirmed unchanged
   installed credentials, private settings and token hash. A new browser session
   signed in as the same member and reopened both saved conversations at their
   original widths. Both prompts and completed replies were still present.
9. Startup output and 21 service logs were saved before teardown. The temporary
   sign-in app was removed from the permitted development organisation.
   `infra/dev-stack/run.sh package-down --id 1` and
   `infra/dev-stack/down.sh --id 1` completed. The final slot status was `free`.

Package-up used the documented local-only
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` switch. This records the
known dev-box host protection gap; it does not qualify production host protection.
The fleet marker stayed set. External model spending was zero euro cents.

## Retry log

| Attempt | Outcome |
| --- | --- |
| Regression test before the helper fix | FAIL: fixture showed the current sentence; helper waited for the old one |
| First full provider test run after the fix | PASS: 6 tests |
| Provider and pilot-browser tests, first combined run | PASS: 10 tests |
| Provider and pilot-browser tests, second combined run | PASS: 10 tests |
| Fresh package, first browser run | PASS: claim, survey, provider, both chats and setup rerun |
| Remaining-step harness retries on this install | NOT RUN: no later harness failure occurred |
| Reinstall for a harness mistake | NOT RUN: exactly one package was installed |

Earlier failed journeys remain in git history at `b34987ab6`. The previous run
stopped at the stale provider confirmation. This run fixes that cause and
completes the remaining steps on its single fresh installation.

## Observed conditions

| Condition | Result |
| --- | --- |
| Exact-source package installation and initial checks | PASS |
| Production sign-in, separate claim link and token printed once | PASS |
| Organisation refusal at 1280 px and 390 px | PASS |
| Secure and HttpOnly session cookie | PASS |
| First owner claim and refused second claim | PASS |
| Survey and approved persona revision 2 | PASS |
| Welcome answer saved; workspace opened after two completion clicks | PASS |
| Welcome page advances by itself | FAIL: separate bug #1267 |
| Free provider credential, reachability and model answer | PASS |
| Shared helper recognises the chat-default confirmation | PASS |
| Member chats switched on | PASS |
| Completed chats at 1280 px and 390 px | PASS |
| Setup rerun keeps live conversations and credentials | PASS |
| Owned package teardown and slot release | PASS |

## Evidence

Eleven current PNGs were visually checked for private content:

- [Owner claim](screenshots/owner-claimed-1280.png) and
  [second-claim refusal](screenshots/claim-reused-1280.png).
- Organisation refusal at [1280 px](screenshots/wrong-organisation-1280.png) and
  [390 px](screenshots/wrong-organisation-390.png).
- [Approved persona](screenshots/approved-persona-1280.png) and
  [welcome completion control](screenshots/completion-needs-click.png).
- [Connected provider with member chats on](screenshots/provider-connected.png).
- Completed chats at [1280 px](screenshots/member-chat-1280.png) and
  [390 px](screenshots/member-chat-390.png).
- Saved chats after setup reran at [1280 px](screenshots/after-rerun-1280.png) and
  [390 px](screenshots/after-rerun-390.png).

[Small result summary](result.json). The older survey and provider-timeout images
remain as history.

Raw logs and the private harness remain outside the repository. Their names are
`admission.log`, `journey-run.log`, `package-prepare.log`, `package-up.log`,
`package-check.log`, `live.log`, `package-down.log`, `down.log`, `status-after.log`,
`provider-tests-2.log`, `provider-tests-3.log` and `typecheck.log`.
Service logs are kept separately. No package failure log was produced. No token,
credential, private path or real email address belongs in this receipt.

## Work log

Fetched main and confirmed it was already included. Reproduced the stale shared
confirmation with a failing test and committed that test first. Fixed the helper,
checked every caller and ran the source checks. Pushed the source and obtained
CI image approvals. Waited for the host to become quiet, then completed the
journey on one fresh slot-1 package without a harness retry. Saved logs and
visually checked the screenshots before updating the evidence.

Final receipt checks: PASS for Markdown, changelog, public privacy, secret scan
and diff whitespace. The PR remains in draft. This round took about 41 minutes;
slice 1 of 1 · agent: about 8.0 h total · rework rounds: 1 as counted
(four fix rounds ran). The owner-extended limits are 12 h and 3 counted rework rounds.

## Setup refusal and guide fixes

Journey: NOT RUN in this fix round. The successful setup and rerun paths keep the
same writes, return values and token handling. Only refusal reporting changes.
The earlier fresh-install journey remains the recorded live evidence. No stack
was claimed or changed in this round. The public DNS and certificate guide has
not been run against a public host; that manual check is NOT RUN.

The package README now links one Debian Nginx and Certbot guide. It shows DNS
records, the package web service's loopback upstream, WebSocket forwarding,
certificate installation, renewal and browser checks. The commands were compared
with the Nginx and Debian Certbot manuals. No host installer or public listener
was added.

Three terminal-command tests first failed because every refusal had the same
message. They were committed before the fix. Missing organisation, private-file
permissions and an existing setup lock now have separate reason codes and safe
messages. The tests also check that private values and paths stay out of output
and the settings file stays unchanged. Each refusal keeps the original cause;
the logger writes only fixed classifications and system error codes.

Source checks: PASS for setup tests twice (16 per run) and bootstrap token,
claim and browser tests twice (25 per run). PASS for event catalogue checks
(179 types), Knip, changelog, Markdown, README limits and diff whitespace.
The new HTTPS guide also passed Markdown checks directly through the same
linter's library. ESLint passed for the changed server file. Infrastructure
ESLint rules remain NOT RUN because the repository configuration ignores those
files; their changed code received a manual style check. The whitespace check
reproduced the old extra line at the end of browser-persona.ts and passes after
its removal.

The redirected-output test still does not prove the terminal guard. The operator
explicitly deferred that finding. Its only change here declares the callback and
options before use, as required by the style finding. No guard or assertion was
weakened. Documentation and style findings were checked by reading the diff and
running the relevant format checks; no behaviour test was invented for them.

Workspace, package and dev-stack typechecks: PASS. Main had moved to `4bc9911f3`;
the rebase completed successfully before the fix. Public privacy and secret scan:
PASS before pushing. The PR stays in draft for the final review.
