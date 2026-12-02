# Server write-route checks

Journey on a fresh dev stack: NOT RUN

Journey: not applicable (test and refactor only)

The task explicitly keeps the latest fresh core journey on main as the live
evidence for this change. No stack was claimed and no browser journey ran.
There are no new screenshots or startup logs.

## What was checked

The test records Fastify routes before registration, then waits for plugins to
finish registering their routes. It tries each session write route without a
session, with another organisation's session and with a signed-in non-member.
Each request must return a non-2xx response and leave the latest event log position
unchanged. Checking this after each request identifies the route that added an event.
The test uses disposable NATS and OpenFGA services and the shared test
database. It reuses the session-cookie and permission-store helpers.

Public and token-authenticated routes have one short allowlist. Optional services
can stay unset, so an unavailable response also passes. This test does not prove
the member checks inside an optional service that is unset. Signed-in live-view
refusals retain their existing audit behaviour; this change does not alter it.

## Failing-test evidence

The first commit added the test before the exported registration function existed.
It failed with `TypeError: registerRoutes is not a function`.

After extracting registration, a temporary `POST /api/probe-unguarded` route
returned HTTP 200 without checking a session. The test failed with:

```text
AssertionError: POST /api/probe-unguarded: no session: HTTP 200: expected true to be false
Test Files  1 failed (1)
Tests       1 failed (1)
```

The temporary route was removed. No access handler was changed.

## Local gates

The final source and test commit is `12dc2f7718649261a19589f775e485db9c84f491`.
Tests and lint/type checks ran under `nice -n 10`.

| Check | Verdict | Result |
| --- | --- | --- |
| Server and member-guard regression tests | PASS | All 65 existing tests passed before and after extraction. |
| Final write-route test, twice | PASS | Both runs passed after the fixture type corrections. |
| Temporary unguarded route | PASS | The expected HTTP 200 failure was observed; the route was removed. |
| Repository typecheck | PASS | All workspaces, package and dev-stack checks. |
| Event catalogue | PASS | 179 event types agree. |
| knip | PASS | No unused code finding; two existing configuration hints. |
| ESLint on changed code | PASS | No errors or warnings. |
| Changelog check | PASS | The branch release note is present. |
| Markdown checks | PASS | All configured Markdown files. |
| Public privacy and secret scan | PASS | No private text or secret finding. |
| Web tests and build | NOT RUN | No web code changed. |
| Full root test suite | NOT RUN | The task requires focused tests. |
| Independent review | NOT RUN | The orchestrator owns this step. |

## Make it right

`buildServer` and the test share the existing route declarations through
`registerRoutes`. The declarations and their order are unchanged. The old inline
registration block now belongs to that function; there is no duplicate route list.
The test has named setup, cleanup, discovery and request functions. Each changed
function is below 80 counted lines and five parameters. No dependency, event
contract or size limit was added or changed.

Shipped code: 9 added plus deleted lines in `apps/server/src/server.ts`.
Tests, documentation and release notes are excluded.

## Work log

1. Read the issue, the owner's option A decision and its delivered fix.
2. Ran the existing server and member-guard tests before changing registration:
   65 tests passed. Committed the new failing test first.
3. Extracted registration and checked the unchanged tests together with the new
   probe: 66 tests passed in each of two runs.
4. Added the temporary unguarded route, observed the expected failure and removed
   it. Corrected the fixture types found by typechecking and kept discovery from
   silently skipping an unsupported HTTP method.
5. Ran the corrected probe twice and completed the local gates. Kept the fresh
   journey exemption explicit instead of claiming a live pass.
