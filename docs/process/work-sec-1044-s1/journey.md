# Server write-route checks

Date: 2 December 2026. Builder's own checks only.
Final source commit: `77eb24748724e4d5cf66b58eacba922c0f6c85bb`.
Rebase onto main `784e34681` completed before the fixes.

## Existing journey evidence

Journey on a fresh dev stack for this slice: NOT RUN.
Journey: not applicable (tests and registration refactor only).

The reused fresh CORE result is PASS in the
[shared library and worker receipt on main](https://github.com/elewa-git/opencrane-new/blob/f950d0124fe2778d5450ce36849aa98285acf787/docs/process/work-style-1189-s6/journey.md).
That receipt tested product revision
`10f378883f1d3a4c654b4ccd05475f2c34f3e0a1` on 29 November 2026.
It records 37 passing startup, CORE and loopback checkpoints, with Playwright at
1280 and 390 px. Its enclosing runner result is PARTIAL after signal 143;
the completed CORE checks passed and separate cleanup checks passed.

This task explicitly authorises reuse for the test and registration-only change.
The route declarations, their order and the access handlers are unchanged.
No secondary stack was claimed, no browser journey ran and no model calls were made.
There are no new screenshots or startup logs. The optional journeys and packaged
installation remain NOT RUN as described in the reused receipt.

## What the test proves

The test discovers write routes through Fastify and waits for plugin registration.
It builds a body from each route's JSON schema, filling required fields by type and
format. A route without a declared schema keeps an empty body. A route used only in this test
requiring a UUID commandId proves that body validation reaches the access refusal.
Each covered request must return 401 or 403 and leave the event log position unchanged.
A 400, 404, 422 or 503 never supplies proof of access refusal.

The test uses disposable NATS and OpenFGA, the shared disposable PostgreSQL database,
and the existing session-cookie and permission-store helpers. Provider, invitation,
integration and onboarding options now reuse those fixtures.

Commented exclusions make the remaining coverage limits explicit:

- NOT RUN: logout, the first-owner claim and three service-token routes in this test.
  Their own tests cover their different credentials.
- NOT RUN: live viewing, which needs a desktop connection absent from this fixture.
- NOT RUN: signed-in checks for four private-memory routes, file uploads and
  screenshots. Their memory, storage, scanning or desktop services are unset.
  Their no-session checks still run.
- NOT RUN: non-member checks for joining, connection selection, profile revocation,
  administrator profile disabling and invitation identity checks. These handlers
  parse bodies internally without declaring a Fastify schema. Joining is also
  intended for people who are not members yet. Their no-session and
  wrong-organisation checks still run.

## Failing proof and restoration

Test-first commit `528dce77f` requires 401 or 403 and adds the route requiring a body before the body helper exists. It failed with HTTP 400 on that fixture.
The earlier two compressed skip branches and missing named CORE reference also
failed focused source checks before their corrections. These checks assess text;
no cosmetic behaviour test was added.

PASS: both reviewer counterexamples made the corrected test fail for their stated
reason. Temporary Vitest transforms changed only the modules loaded by those runs:

```text
POST /api/probe-unguarded: no session: HTTP 200: expected [ 401, 403 ] to include 200
POST /members/join: another organisation: HTTP 400: expected [ 401, 403 ] to include 400
```

The first added a discovered, non-allowlisted POST route requiring a UUID commandId.
Its unguarded handler returned 200 for all three outsiders with the generated valid
body. The second removed the combined organisation refusal in acceptInvitation.
The wrong-organisation request then reached body parsing and returned 400.
Both runs exited 1. The temporary transforms were removed before the final tests;
no access handler changed. Raw output stays on the build box as
`sec-1044-s1-required-body.log` and `sec-1044-s1-organisation.log`.

## Local gates

All test, typecheck and lint commands used `nice -n 10`. Vitest used at most two
workers and the prescribed shared disposable database. No full root suite ran.

| Check | Verdict | Result |
| --- | --- | --- |
| Final write-route test, twice | PASS | 1 test in the first run; 66 tests across three files in the second. |
| Existing server and member-guard tests | PASS | All 65 unchanged tests passed in the second run. |
| Both reviewer counterexamples | PASS | Each expected failure was observed; transforms removed. |
| Repository and final server typecheck | PASS | All workspaces, package and dev-stack checks; final server check. |
| Event catalogue | PASS | 179 event types agree. |
| knip | PASS | No unused code finding; two existing configuration hints. |
| ESLint on changed code | PASS | No errors or warnings. |
| Changelog check | PASS | Branch release note updated. |
| Markdown checks | PASS | All 641 configured Markdown files. |
| Public privacy and secret scan | PASS | No private text or secret finding. |
| New live journey and web tests/build | NOT RUN | Task excludes a journey; no web code changed. |
| Full root test suite | NOT RUN | Focused tests only. |

The two final test runs took 27.04 and 31.70 seconds. Raw output is retained as
`final-test-1.log` and `final-test-2.log` on the build box.

## Make it right

The body helper owns the sample values once and parses the schema fields it uses.
No dependency or event contract changed. Every changed function stays below the
function-size and parameter limits. Both original skip branches now have braces,
separate continue statements and comments explaining why the requests are excluded.
The readme contract and release note describe the stricter assertion and exclusions.
Product source still changes only server.ts to share registration: nine added plus
deleted lines. No journey-covered behaviour changed in this rework.
