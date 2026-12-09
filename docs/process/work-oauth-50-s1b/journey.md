# Personal tool consent journey

Journey source: `e85c5752450f743576afbe2d5ac98b4cbb72e40c`.

Journey on a fresh dev stack: FAIL.

Startup chat passed at both widths. The focused OAuth callback returned unknown at
1280 px before Connected, tool use or replay. The PR remains draft. Untested steps are
not counted as passes.

## Current fresh qualification

9 December 2026 (UTC). Slot 1 was claimed after the one-minute load stayed below 8
for three minutes. One fresh install used `up.sh --fresh --id 1`. The live pilot was
untouched. The free model and local provider used synthetic accounts; paid model spend
was 0 euro cents.

The built-in startup chat check passed at 390 and 1280 px. First reply text appeared
after 25,280 ms on mobile and 14,890 ms on desktop. The slot's dispatcher log had 0
occurrences of `timeout exceeded when trying to connect`.

The focused OAuth journey ran once at 1280 px. The real server refused the first
malformed consent start. My tools allowed another start, showed the reviewed read
scope and kept the same provider link after reload. Cancelling provider consent
returned to My tools and allowed another attempt. After consent was allowed, the
callback returned HTTP 409 with `unknown`. My tools did not show Connected. The server
logged an unclassified OAuth failure; its cause is not known.

| Condition | 1280 px | 390 px |
| --- | --- | --- |
| First malformed consent start is refused | [PASS](rerun/refused-start-1280.png) | NOT RUN |
| Review scopes and keep the sign-in link after reload | [PASS](rerun/reloaded-scopes-1280.png) | NOT RUN |
| Cancel provider consent and allow another attempt | [PASS](rerun/cancelled-1280.png) | NOT RUN |
| Allow consent and see Connected | [FAIL](rerun/failed-1280.png) | NOT RUN |
| Receive the local tool's quote in chat | NOT RUN | NOT RUN |
| Stay Connected after catalogue replay with `--verify` | NOT RUN | NOT RUN |

The focused run stopped at the desktop callback failure. Chat and catalogue replay did
not run. There was one focused attempt, no retry and no harness correction. The small
[result summary](rerun/results.json) records this run. Startup chat screenshots are
available at [1280 px](rerun/startup-chat-1280.png) and [390 px](rerun/startup-chat-390.png).

## Startup and teardown

Fresh startup passed owner bootstrap, provider setup, website readiness and the built-in
browser journey. The focused browser journey then failed at the OAuth callback. The
launcher stopped normally. `down.sh --id 1` returned 0, and the final slot status was
free. The live pilot was not used.

Startup and service logs were copied before teardown. Raw files remain outside the
repository as `dispatcher.log`, `server.log`, `stage-b-server.log` and the other service
logs. The local account fixture and raw demo call record also remain outside the
repository. No private log path or account key is included here.

## Recovery fixes and test proof

Tests were committed first in `62229daa6`. Before the fix, reloading lost the reviewed
scopes and link, and a refused start left `pending` in storage. Both regression tests
failed for those reasons. The fix retains the reviewed link and scopes, clears a
pending start after HTTP 400, 401 or 403, and retains the original check after an
uncertain reply. No provider code or token is stored in the browser.

The HTTP test now uses a forged state with the required 43-character shape. It also
checks mismatched handoff members and silos, the route's silo check, and unchanged
event counts after refusal. The reader test retains denial for another member's
personal assistant. Each rule was removed separately in memory; product files
were not changed by the probes.

| Rule removed in memory | Expected test failure observed |
| --- | --- |
| Callback state equality | HTTP 302 instead of 409 |
| Handoff member matching | HTTP 200 instead of 409 |
| Handoff silo matching | HTTP 200 instead of 409 |
| Route silo matching | HTTP 409 instead of 403 |
| Reader's assistant denial | `assistantAllowed: true` instead of `false` |

All five failure proofs: PASS. Raw probe logs remain outside the repository as
`mutation-state.log`, `mutation-member.log`, `mutation-silo.log`, `mutation-route.log`
and `mutation-assistant.log`.

The listed guards now have braces. Scope lookup and splitting use separate statements.
Comments explain cookie purpose, session binding and cancellation checking. The unused
handoff expiry field was removed; the actual attempt deadline remains enforced.

## Current own checks

All tests, lint and typechecks ran under `nice -n 10`. No full root test suite ran.

| Check | Result |
| --- | --- |
| Focused server and model tests, twice | PASS, 46 per run |
| Web component tests, twice | PASS, 5 per run |
| Final HTTP test after its cookie assertion, twice | PASS, 3 per run |
| Five in-memory failure proofs | PASS |
| Workspace typechecks, with the corrected server checked again | PASS |
| Package, dev-stack and explicit browser-driver typechecks | PASS |
| Event catalogue | PASS, 179 event types |
| Knip | PASS |
| Changelog check | PASS |
| Changed-file ESLint, including explicit checks for both harness files | PASS |
| Markdown check, including this receipt | PASS |
| Public privacy check and secret scan | PASS before this receipt push |
| Guarded cleanup confirmation and final free-slot status | PASS |

The first workspace typecheck found a possibly missing cookie in the new HTTP test.
An explicit assertion fixed it. The server typecheck then passed; all other workspace
checks and the package, dev-stack and browser-driver checks passed. CI run 48410860456
passed for source head `e85c5752450f743576afbe2d5ac98b4cbb72e40c`. The receipt-only update
will have its own CI result.

## Earlier qualification

Application source: `ea392cd4528b83818bb76499dde29f07fee64237`.

Journey on a fresh dev stack: PARTIAL.
The requested OAuth journey is PASS at 1280 and 390 px, including catalogue replay.
The built-in startup chat check is FAIL, as recorded below. It is not counted as a pass.
The live pilot in slot 2 was excluded and untouched.

## Fresh OAuth journey

9 December 2026 (UTC). Slot 1 was claimed at 13:24 after load stayed below 8 for
195 seconds. One fresh install ran with `up.sh --fresh --id 1`. Every stack command
named slot 1. The free model and guarded local provider made no real provider calls.
The provider used only synthetic accounts and the existing checked TLS transport.

At both widths, the member reviewed `openid` and `records.read`. The blocked write
scope was absent. Cancelling created no new connection. Allowing consent returned
to Connected in My tools, which remained Connected after reload. Chat returned the
local quote for DEMO-001: 12500 euro cents, acting as `local-account`.

`npm run replay -- mcp-catalogue --verify` then rebuilt the catalogue. My tools still
showed Connected at both widths. The connection list was still loading in those
screenshots; only the checked Connected status is claimed for this step.

| Condition | Result | Evidence |
| --- | --- | --- |
| Visible scopes and local provider at 1280 px | PASS | [Scopes](scopes-1280.png), [provider](provider-1280.png) |
| Cancelled attempt at 1280 px | PASS | [Cancellation](cancelled-1280.png) |
| Consent and Connected at 1280 px | PASS | [Connected](connected-1280.png) |
| Tool result in chat at 1280 px | PASS | [Chat](chat-tool-1280.png) |
| Visible scopes and local provider at 390 px | PASS | [Scopes](scopes-390.png), [provider](provider-390.png) |
| Cancelled attempt at 390 px | PASS | [Cancellation](cancelled-390.png) |
| Consent and Connected at 390 px | PASS | [Connected](connected-390.png) |
| Tool result in chat at 390 px | PASS | [Chat](chat-tool-390.png) |
| Connected after catalogue replay at both widths | PASS | [1280 px](replayed-connection-1280.png), [390 px](replayed-connection-390.png) |
| Guarded `down.sh --id 1`, then status reports free | PASS | Exit 0; slot released |

All new screenshots were visually checked. They show no credentials or email addresses.
The 390 px scope screenshot shows a tool-choice loading failure. That panel loaded
later, and the consent and chat checks passed. Separate tool-choice editing was NOT RUN.

## Startup failure and one harness correction

Fresh startup passed bootstrap, provider setup and website readiness. Its built-in
chat check then timed out after 120 seconds waiting for `.caret`. Status showed all
listed services healthy. The startup check is FAIL. Its timeout and assertion were
not changed, and startup was not rerun.

The first focused attempt stopped before consent: My tools showed the local server
as unavailable. Read-only checks found both grants saved and applied, and direct
member access passed. The publication was still pending. Its history showed a
publication request followed by two failed catalogue checks. Those failures required
a new review; later successful checks could not restore the pending publication.
[The first setup screen](setup-unavailable-1280.png) records this failure.

Harness correction 1: the driver now waits for a successful models catalogue check
before review and waits for confirmed publication before opening consent. The
remaining steps ran on the SAME install after reviewing and publishing the current
facts through the normal admin API. Registration, discovery and grants were not
repeated. Both widths and replay then passed. There was no second fresh install,
product change, longer timeout or weakened access check.

Startup and service logs were saved before teardown. Raw files stay outside the
repository: `startup.log`, `last-error.log`, `qualification-failure.log`,
`oauth-journey.log`, `oauth-diagnose-policy.log`, `oauth-events.log`,
`oauth-remaining.log`, `models-container-final.log`, `down.log` and the service logs.
Waiting samples are in `quiet-watch.jsonl`. The first claim was refused at 12:37
because another task had just taken the slot. Waiting continued until its release.

## Access refusal fix

The new regression test was committed before the fix. It failed with HTTP 503 on
both OAuth write routes for a signed-in non-member. The existing test of every
session write route failed for the same reason.

The routes now look up membership before checking whether OAuth is configured.
A non-member receives HTTP 403 with the usual refusal body, and no event is added.
The route's session, organisation, Origin, grant and lifecycle checks remain in place.
The existing test of every session write route is unchanged.

[CI before the journey](https://github.com/elewa-git/opencrane-new/actions/runs/48295639360):
PASS. All four test shards, fixtures and checks passed; `ci-ok` is green.

## Own checks

All local tests, lint and typechecks ran under `nice -n 10`.

| Check | Result |
| --- | --- |
| Test-first reproduction of both HTTP 503 failures | PASS |
| Changed write-route and OAuth tests, twice: 5 tests per run | PASS |
| Exact HTTP 403, refusal body and no added events on both routes | PASS |
| Root typecheck | PASS |
| Event catalogue: 179 types | PASS |
| Knip | PASS |
| Changelog check | PASS |
| Changed-file ESLint, including the browser driver | PASS |
| Browser driver typecheck | PASS |
| Markdown check | PASS |
| Public privacy check and secret scan before the source push | PASS |
| Source CI, including the previously failing test shard | PASS |

No new dependency was added. After rebasing on main, the slice contains 674 changed
shipped-code lines: 636 in application and library source, and 38 in infrastructure
and tool code. Tests, documents and screenshots are excluded. This journey rerun added
no shipped code. The local provider lets the flow run without a third-party account.

The earlier failure below remains historical evidence.

## Initial fresh run

Source: `6b3faa4d19fcb5bff9c6978cb8055b5852ed6317`. Result: FAIL.

Slot 1 was free and the one-minute load stayed below 8 for 198 seconds before
the claim at 08:56 UTC on 9 December 2026. The stack started from empty data.
Its built-in checks reached the browser journeys, then the members replay command
hit its existing 60-second limit. Services remained healthy. The startup check is FAIL.
The timeout was not changed and no guard was bypassed.

The focused browser journey used real application sign-in and a local OAuth provider.
The provider had no third-party accounts. The guarded local transport retained the
production address and TLS checks. The free model requested the actual local tool.

At 1280 px, the browser reviewed read scopes, cancelled, returned with no connection,
then approved consent and saw Connected after reloading My tools. An earlier run
received the tool's quote but stopped on an incorrect accessible button name in the
driver. After correcting that name, the repeated run returned no quote. The 390 px
journey was NOT RUN.

A diagnostic confirmed that the account was selected and the assistant was allowed.
That read took 994 ms. Chat has an existing one-second tool-list limit, and the server
recorded a failed tool-list build. Tests then reproduced the serial reads and repeated
assistant history read. The fix reuses the incremental assistant reader and loads
these independent facts together. It does not extend the deadline or add a retry.

The latest 20 service logs were copied before teardown. Raw files remain outside the
repository: `startup.log`, `last-error.log`, `qualification-failure.log`,
`oauth-journey.log`, `oauth-diagnose.log` and `models-container.log`.
The fixture was stopped and `down.sh --id 1` completed successfully.

| Initial desktop evidence | Screenshot |
| --- | --- |
| Read scopes before leaving the application | [Scopes](initial/scopes-1280.png) |
| Local provider consent | [Provider](initial/provider-1280.png) |
| Cancellation leaves no connection | [Cancelled](initial/cancelled-1280.png) |
| Saved account and Connected status | [Connected](initial/connected-1280.png) |
| Repeated chat returned no quote | [Failed chat](initial/failed-1280.png) |
