# Customer sign-in setup

Journey on a fresh dev stack: FAIL.

No complete fresh-install journey passed. Two fresh packages installed successfully,
but my browser harness stopped before submitting the owner claim. The corrected
repeat was NOT RUN: slot-1 directory ownership checks refused claims,
and the combined two-hour admission wait expired. This capability is not qualified
for merge.

The tested product commit is `e90a79b56c81b377f573d699ce66470d9b6158a6`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47510651114),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47510649590)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47510652807)
all passed for that exact commit. Both approval artifact sets were present and
unexpired before each package attempt.

## Fresh package attempts

Each installation used a new slot-1 namespace and the approved images. Slot 2 and
Tailscale Serve were untouched. Before each successful claim of slot 1, the slot
was free, no other non-pilot package was running, and load had stayed below six
for at least five minutes. Free disk space was 124.0 GB and 119.4 GB respectively;
DiskPressure was False.

1. Preparation created private production settings for the test organisation and
   the exact HTTPS callback. The setup command ran through a terminal and printed
   the claim link and token on separate lines once. Its output stayed in memory;
   no token entered a URL, log, screenshot or saved output.
2. The package installed, completed its first backup and opened sign-in. The first
   attempt then stopped before browser use: my harness omitted the required target
   identity when checking the package forwarder. Startup and service logs were
   copied before teardown. The package and slot were removed; status reported free.
3. The second fresh installation repeated preparation and installation. A local
   HTTPS stand-in forwarded the browser to the owned package. A real Zitadel token
   was refused against a different organisation pin at 1280 px and 390 px. The
   probe used the packaged auth code; it did not change any other organisation.
   The browser received no authenticated session from the probe.
4. Normal sign-in reached the claim form. My harness then failed its sign-in
   assertion. It assumed the old cookie name; current production cookies use a
   `__Host-` prefix. No owner claim was submitted. Logs and screenshots were copied
   before teardown; status again reported free. Temporary sign-in apps were removed.
5. The harness now uses the current forwarder target check, the auth configuration
   helper for cookie names and the existing provider setup helpers. Further claims
   were retried within the shared waiting budget. The ownership guard returned:
   `DEV_STACK_DIR must be an empty dedicated directory outside the repository, or owned by this worktree`.
   Later attempts also failed to obtain the slot. No directory was changed to
   bypass the checks. The corrected repeat remains NOT RUN.

The package-up commands used the documented local-only
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` switch. This accepts the
known dev-box host protection gap; it is not a production host protection PASS.
The free model stand-in was selected. No paid model call ran; external spending
was zero euro cents. The fleet marker stayed set.

## Observed conditions

| Condition | Result |
| --- | --- |
| Fresh package installation and normal warm-up | PASS, twice |
| Organisation, exact callback, production mode and Secure-cookie settings | PASS |
| Claim link and separate token printed once | PASS, once per fresh install |
| Different organisation pin refused at 1280 px and 390 px | PASS |
| Member claims ownership once | NOT RUN |
| Second claim is refused | NOT RUN |
| Chat at 1280 px and 390 px | NOT RUN |
| Rerun preserves live conversations and credentials | NOT RUN |

The unit tests cover identical reruns, but they do not replace the missing live
rerun and chat checks. Cookie attributes also need the corrected browser check.

## Screenshots and logs

These PNGs were copied before teardown and visually checked for private content:

- [Organisation refusal at 1280 px](screenshots/wrong-organisation-1280.png).
- [Organisation refusal at 390 px](screenshots/wrong-organisation-390.png).
- [Signed-in claim form before the harness stopped](screenshots/signed-in-before-harness-failure.png).

[Small result summary](result.json). Raw files stay on the build box, outside the
repository: `package-prepare.log`, `package-up.log`, `live.log`, `down.log`,
`status-after.log`, `admission.log` and the per-service log files. Both owned
installations were torn down. No slot was claimed for the corrected repeat.

## Source checks and code cleanup

- PASS: setup tests twice, 13 tests per final run. The first test commit failed
  because the setup module did not yet exist.
- PASS: token and ownership tests twice, 24 tests per run; package preparation and
  preflight checks, 135 tests.
- PASS: bypassing the shared public-settings guard failed all five development
  exception tests. The guard was restored and the setup tests passed again.
- PASS: workspace, package and development-stack typechecks; event catalogue;
  Knip; changed-file ESLint; changelog; Markdown; README contracts; recorded reads.
- Local web build and tests: NOT RUN, because no web source changed. Hosted CI,
  including its browser fixtures, passed.

Token creation is shared with the existing bootstrap command. The setup command
reuses the public-settings guard and separates private file reading, pinning,
rerun checks and terminal output. The old inline error callback became a named
function. Repeated README process detail was shortened to fit the manual guide.
No dependency, event type, whole-stream read or lint limit was added.
The shipped-code change is 159 added plus deleted lines, excluding tests and docs.
