# Personal tool consent journey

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

No new dependency was added. Shipped code is 807 added and deleted lines: 639 in
application and library source, 58 in the local test launcher and transport, and
110 in the shared local provider used by that launcher. Tests, the browser driver,
documents and screenshots are excluded. The local provider lets the complete flow
run without a third-party account.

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
