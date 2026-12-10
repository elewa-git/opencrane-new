# Personal tool consent journey

Product source: `2db066561ec995f737bd29c15c53442d1a1ae6a3`.

Journey on a fresh dev stack: PASS.

The requested consent, chat tool and replay checks passed at 1280 and 390 px on
one fresh install. One navigation mistake in the driver was corrected. Only the
remaining mobile and replay steps ran again, on the SAME install. The PR remains draft.

## Root cause and test proof

The previous failed run recorded `connection.oauth_exchange_claimed`: the event
that permits exchange of the provider's one-use code. The callback had passed the
state, member and silo checks far enough to save that claim.

The old fixture credential shared an eight-character piece with `local-account`,
the public account label. The existing credential-leak check correctly refused
that identity. The HTTP test reproduces HTTP 409 after refused start, scope review,
reload, cancellation, a new start and allowed consent with such a credential.
The same sequence reaches Connected with an opaque credential.

The local harness now generates separate opaque credentials for its two test
accounts. It checks an optional supplied credential before launching the provider,
using the product's existing credential filter. All state, member, silo and
credential-leak checks remain in place.

The server retains private error causes for its fixed log categories. The failing
identity check now logs `oauth_identity_unavailable`; a wrong callback state logs
`oauth_state_mismatch`. HTTP replies still contain only the fixed `unknown` status
when completion is unconfirmed. Callback values, cookies and tokens stay private.

Tests were committed first in `50833c294` and `4beb6dcba`. The diagnostic test failed
on `unclassified` logging. The launcher test failed because it accepted an unsafe
fixture. Both now pass. Removing the credential-leak check in memory makes the
unsafe-credential callback return HTTP 302 instead of 409 and fails the regression.
The probe changed no product file.

## Fresh qualification

10 December 2026 (UTC). Slot 1 was claimed at 07:18 after it was free and the
one-minute load stayed below 8 for 197 seconds. The live pilot in slot 2 was
excluded and untouched. One `up.sh --fresh --id 1` started empty data.
The free model and local provider used synthetic accounts. Paid model spend was
0 euro cents.

At both widths, the member reviewed `openid` and `records.read`. The blocked write
scope was absent. Reload retained the original provider link. Cancelling connected
no new account. A new allowed attempt returned to Connected, which survived reload.
Chat returned quote DEMO-001 for 12500 euro cents, acting as `local-account`.
Catalogue replay with `--verify` preserved Connected at both widths.

| Condition | 1280 px | 390 px |
| --- | --- | --- |
| Malformed first start is refused | [PASS](round3/refused-start-1280.png) | [PASS](round3/refused-start-390.png) |
| Review scopes and keep the link after reload | [PASS](round3/reloaded-scopes-1280.png) | [PASS](round3/reloaded-scopes-390.png) |
| Cancel provider consent and allow another attempt | [PASS](round3/cancelled-1280.png) | [PASS](round3/cancelled-390.png) |
| Allow consent, see Connected and reload | [PASS](round3/connected-1280.png) | [PASS](round3/connected-390.png) |
| Receive the local tool's quote in chat | [PASS](round3/chat-tool-1280.png) | [PASS](round3/chat-tool-390.png) |
| Stay Connected after catalogue replay | [PASS](round3/replayed-connection-1280.png) | [PASS](round3/replayed-connection-390.png) |

The [combined result](round3/results.json) records the completed steps.
The dispatcher log contained **0** lines with
`timeout exceeded when trying to connect`; the [counts](round3/counts.json) also
record one fresh install, one focused harness retry and zero paid model spend.
All seventeen focused screenshots, including the failed navigation capture, were
visually checked. They show no credentials or email addresses.
The replay captures show Connected while the connection list is still loading.
Editing the separate assistant choices was NOT RUN.

## One harness correction on the same install

The initial focused run passed desktop consent and chat. Mobile then failed while
waiting for My tools controls. Its [failure capture](round3/failed-390.png) shows
the chat page. The sign-in helper had waited only for return to the application
origin, before the sign-in page finished opening the workspace.

The driver now waits for the member's chat composer before its next navigation.
No timeout or assertion was loosened. A continuation reused the existing reviewed
server, settings and grants. It ran mobile consent and chat, then replay at both
widths. Desktop consent and chat were not repeated. There was no product change,
second install or second startup. The [initial result](round3/partial-results.json)
keeps the first failure explicit.

## Startup and teardown

Fresh startup: PASS. Owner bootstrap, free provider setup, website readiness,
built-in browser checks and final listener checks passed. First reply text appeared
after 19,456 ms at 390 px and 13,889 ms at 1280 px. The built-in desktop upload
check reported one upload retry and zero preview retries. Its assertions and
retry behaviour were unchanged.

Logs were saved after the navigation failure and again after the completed journey,
before teardown. The local provider launcher stopped normally. `down.sh --id 1`
returned 0, and final status reported `free`. The live pilot was untouched.
Raw logs and startup captures remain outside the repository. Relevant file names
are `startup.log`, `oauth-journey.log`, `oauth-remaining.log`, `dispatcher.log`,
`stage-b-server.log` and `down.log`. No private path or credential is recorded here.

## Own checks

Tests, lint, typechecks and builds ran under `nice -n 10`. No full root test suite
ran, and no test batch overlapped the live-view qualification.

| Check | Result |
| --- | --- |
| Changed HTTP and fixture tests plus identity tests, twice | PASS, 38 per run |
| Selected OAuth model tests | PASS, 257; the other 358 tests in that file were skipped |
| Credential-leak failure proof in memory | PASS, the unsafe callback test failed with HTTP 302 |
| Full workspace, package and dev-stack typechecks | PASS |
| Explicit browser-driver typecheck after its correction | PASS |
| Event catalogue | PASS, 179 event types |
| Knip and changelog check | PASS |
| Changed-file ESLint, including the corrected harness | PASS |
| Markdown, public privacy and secret checks, including this receipt | PASS |
| Guarded teardown and final free-slot status | PASS |

The first Knip run found the fixture test using a dependency outside its owning
workspace. Moving that test into the server package fixed it. The final Knip run
passed. No dependency or ignore exception was added.

## Previous qualification

The 9 December rerun failed at the desktop callback before Connected, tool use or
replay. Its [result](rerun/results.json) and [failure capture](rerun/failed-1280.png)
remain available. The root cause above explains that refusal. Earlier recovery and
access checks are recorded in the preceding commits; they are not counted as a new
review or a pass for a skipped condition in this run.
