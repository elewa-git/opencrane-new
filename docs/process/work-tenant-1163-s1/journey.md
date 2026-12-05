# Customer sign-in setup

Journey on a fresh dev stack: FAIL.

One corrected journey ran on a fresh slot-1 package. Setup printed the claim link
and separate token once. The member claimed ownership, and a second claim was
refused. The harness then stopped at the welcome survey while expecting the
Settings link. Chats at both widths and live setup rerun checks remain NOT RUN.
No product bug was demonstrated. This capability is not qualified for merge.

## Source and admission

The tested product commit is `e90a79b56c81b377f573d699ce66470d9b6158a6`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47510651114),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47510649590)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47510652807)
passed for that commit. Both approval artifact sets were present and unexpired
before preparation.

Fetching main found no change: `origin/main` remained `e8b167718` and was already
an ancestor of this branch. No rebase was needed or left unfinished. The receipt
commit was saved on a backup branch. The checkout temporarily used the approved
product commit for the package run, then returned to the receipt commit.

Admission waited from 13:26 to 14:52 UTC on 5 December 2026, about 86 minutes.
Directory ownership refusals and another task's claims were treated as busy.
No other task's directory was changed. Load and slot status were checked every
30 seconds when the shared lock allowed it; ownership-refused claims were retried
about every two minutes. Slot 1 was claimed only after it reported free, no other
non-pilot package was running, and load stayed below six for more than five
minutes. Free disk space was 116,971,167,744 bytes; DiskPressure was False.
Slot 2, its permanent forwarder and Tailscale Serve were untouched.

## Corrected fresh package journey

The run started at 14:52 UTC and teardown finished at 15:00 UTC. It used a new
slot-1 namespace and the approved images. Exactly one journey ran this round.

1. Package preparation created private production settings for the permitted
   development organisation and exact HTTPS callback. Setup ran through a terminal
   and printed the claim link and token on separate lines once. The harness held
   the token in memory. No token entered a URL, log, screenshot or saved output.
2. The fresh package installed, completed its first backup and warmed sign-in.
   The corrected forwarder check included the recorded target identity. A local
   HTTPS stand-in forwarded the browser to this package.
3. Real sign-in was refused against a different organisation pin at 1280 px and
   390 px. The probe used packaged auth code and changed no other organisation.
   Normal sign-in passed the current `__Host-` cookie check, including Secure and
   HttpOnly attributes.
4. The signed-in member submitted the setup token and became the silo owner.
   Submitting it again showed “This token has already been used.” The form cleared
   the token. People and groups confirmed the owner and applied permissions.
5. The harness opened the workspace and tried to click Settings. The product
   correctly showed the welcome survey for this new account. The Settings link
   was unavailable there, so the browser timed out. Existing chat journeys handle
   the “Skip welcome setup” button; this private harness omitted that step.
   No provider was connected and no chat was sent.
6. Startup output and 21 service log files were saved before teardown. The
   temporary sign-in app was removed from the permitted development organisation.
   Package-down and down both completed, and slot status reported free. The
   one-run limit was honoured; no further fresh journey was attempted.

The previous two installations stopped before claiming ownership: first at the
old forwarder check, then at the old cookie-name assertion. Their corrected
repeat had been NOT RUN after its admission budget expired. Those two corrections
were retained and both checks passed in this run.

The package-up command used the documented local-only
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` switch. This accepts the
known dev-box host protection gap; it is not a production host protection PASS.
The free model stand-in was selected. No paid model call ran; external spending
was zero euro cents. The fleet marker stayed set.

## Observed conditions

| Condition | Result |
| --- | --- |
| Fresh package installation and normal warm-up | PASS |
| Organisation, exact callback and production settings | PASS |
| Secure and HttpOnly session cookie with the current name | PASS |
| Claim link and separate token printed once | PASS |
| Different organisation pin refused at 1280 px and 390 px | PASS |
| Member claims ownership once | PASS |
| Second claim is refused and clears the token field | PASS |
| Owner and applied permissions shown in People and groups | PASS |
| Chat at 1280 px and 390 px | NOT RUN |
| Rerun preserves live conversations and credentials | NOT RUN |
| Owned package teardown and slot release | PASS |

The unit tests cover identical reruns, but do not replace the missing live rerun
and chat checks. Another authorised journey needs to handle the normal welcome
survey before opening Settings. This run does not establish that it will pass.

## Screenshots and logs

These PNGs were visually checked for private content:

- [Organisation refusal at 1280 px](screenshots/wrong-organisation-1280.png).
- [Organisation refusal at 390 px](screenshots/wrong-organisation-390.png).
- [First owner claim accepted](screenshots/owner-claimed-1280.png).
- [Second claim refused](screenshots/claim-reused-1280.png).
- [Welcome survey where the harness stopped](screenshots/welcome-survey-1280.png).

[Small result summary](result.json). Raw files remain outside the repository:
`package-prepare.log`, `package-up.log`, `package-check.log`, `live.log`,
`package-down.log`, `down.log`, `status-after.log`, `admission.log`,
`private-error.json` and the per-service log files. No failure.log was produced.

## Source checks and code cleanup

This round changed evidence only. No product fix, dependency, event type,
whole-stream read or lint limit was added. No assertion was weakened.

- PASS: setup tests twice, 13 tests per run.
- PASS: token and claim tests twice, 24 tests per run.
- PASS: workspace, package and development-stack typechecks; event catalogue;
  Knip; changelog. Knip reported two existing configuration hints.
- PASS: ESLint on the changed server source. Package files were also supplied,
  but the repository configuration ignores `infra`; those files were not linted.
- PASS: Markdown; public privacy; secret scan; diff whitespace checks.
- Local web build and tests: NOT RUN. No web source changed.

Earlier source checks passed 135 package tests and the guard-strength probe:
bypassing the shared public-settings guard failed all five development exception
tests. The guard was restored and setup tests passed again. Those checks were
not repeated this round. Hosted CI passed for the tested product commit.
