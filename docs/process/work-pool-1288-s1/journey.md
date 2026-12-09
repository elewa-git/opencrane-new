# Dispatcher database connections

Date: 9 December 2026.
Final product commit: `db4b8cb917e8be69313774b6aebae4eb9d3271e7`.
Earlier live-tested commit: `0bb812ef80f4d66877a0e8d6d70361c150c712df`.

Journey on a fresh dev stack: FAIL. The final source started on fresh secondary
slot 1. Standard startup checks passed, but the full dispatcher log had five
connection timeouts. The journey stopped after those errors were found.

## Root cause and repair

One ten-connection pool served queue queries and reaction transactions. Dispatch
keeps one connection for its lifetime. Each enabled reaction started four workers,
and reactions hold their transactions while waiting for outside services. Empty
queues also poll together. Both uses could exhaust the pool while PostgreSQL still
had room. The transaction helper already returns clients on success and failure.

Queue creation also removes settings from pg-boss's cache. The queue checks did
not refill that cache. New pollers then requested the same settings together.
All nine matching errors in the core attempt came through these settings reads.
Later polling bursts also produced connection-handshake timeouts.

The final repair uses two pools for the same jobs database. A four-connection pool
handles short queue queries. A separate pool allows one transaction per reaction
slot and one connection for dispatch. Each queue has two workers by default, so
independent streams can still run together. The total connection budget stays the
same as the earlier sizing repair; queue queries cannot consume the held slots.

After creating queues, startup stops and starts pg-boss with `close: false` before
reaction workers run. The supplied database stays open. This loads all queue settings
in one read before pollers start. No failure retry, longer timeout or longer polling
interval was added. Connection acquisition still times out after one second.

The packaged worker starts the same production entrypoint and receives the same
pools and settings. A live packaged installation is NOT RUN. The live pilot was
not read or changed.

## Test-first evidence

- `944cc95ec`: holding 52 reaction slots admitted nine transactions and refused
  43 with `timeout exceeded when trying to connect` before the sizing repair.
- `4d7e8fa12`: three empty queues with four slow polls each left no connection
  for an unrelated query. The expected connection timeout was observed.
- `75a4f5358`: new queue settings exhausted a shared pool, and filling the
  production worker's transaction pool prevented a queue fetch. Both tests failed
  with the reported connection timeout before the final repair.
- The final four targeted regressions pass with real disposable PostgreSQL and NATS.
  The capacity test reserves all configured reaction slots. The isolation test fills
  the transaction pool completely and still fetches a job through the query pool.

Other worker fixtures use one worker per queue because concurrent test files share
one database server. One intermediate parallel run exhausted that shared server
before the fixture adjustment. The capacity test still reserves every production slot.

## Earlier live attempts

Both starts used fresh secondary slot 1 and the free stand-in model. Each followed
a recorded three-minute window with load below 8 and the slot free. Slot 2, the
owner stack and the permanent pilot forwarder were not used. Logs and screenshots
were copied before teardown, and both claimed starts were released.

1. The first start tested sizing with four workers per queue. Owner bootstrap
   passed, then provider setup returned HTTP 503. The dispatcher had 55 matching
   timeout lines. No browser journey started. The
   [first startup count](first-startup-counts.json) records that source revision.
2. The second start used two workers per queue. Owner bootstrap, provider setup
   and website readiness passed. The browser signed in and reached the 390 px chat,
   reload, Stop and PDF upload/preview steps. Its screenshots were saved.
3. The 1280 px chat showed a failed reply. The core runner then exhausted its
   existing 120-second wait for reply text. It reported no browser transport failures.
   The remaining core steps did not complete. Whole-startup status is PARTIAL.
4. The [core attempt count](core-attempt-counts.json) records nine matching
   dispatcher timeout lines. The zero-timeout acceptance condition therefore FAILS.
5. The final pool separation and queue-settings repair was made test-first after
   teardown. Its final-head run is recorded below.

The [390 px chat](attempt-2-workspace-390.png) shows a completed reply and a stopped
partial reply. The [1280 px failure](attempt-2-chat-failure.png) shows the failed reply.

Raw files remain outside the repository: `startup.log`, `startup-second.log`,
`dispatcher.log`, `failure.log`, `last-error.log`, `test-red.log`,
`polling-red-corrected.log`, `isolation-cache-red.log` and `final-tests.log`.
The repository contains only this summary, small count files and selected screenshots.

## Final-head run

The final source commit was `db4b8cb917e8be69313774b6aebae4eb9d3271e7`.
I claimed fresh secondary slot 1 after the load stayed below 8 for three minutes.
Slot 2 and the live pilot were not used.

Owner bootstrap, provider setup and website readiness passed. The status check
reported all services healthy. The journey runner first ended with status 143
before returning its result. Same-stack retries reached the later core screens;
one retry remained active after another session ended. I stopped the runners once
the dispatcher errors were confirmed. The incomplete run is not a passing journey.

1. Start a fresh stack and confirm owner setup, provider setup and website
   readiness.
2. Sign in and open the personal chat at 390 px and 1280 px.
3. Send the short chat prompts, stop a partial reply and upload a PDF at both
   widths. The chat replies and PDF previews appear in the saved screenshots.
4. Continue through the account and action screens shown below.
5. Stop after finding the dispatcher timeouts, copy the logs and screenshots,
   then release slot 1.

The dispatcher log contained **five** lines matching `timeout exceeded when
trying to connect` across startup and the journey attempts. They occurred at
18:00:03 UTC:

- 18:00:03.070 — `cleanup-memory-dead`
- 18:00:03.101 — `claim-computer`
- 18:00:03.102 — `seed-provider-default`
- 18:00:03.103 — `create-assistant`
- 18:00:03.104 — `complete-welcome`

I stopped the journey after finding those timeouts. The zero-timeout condition
failed, so the core journey verdict is **FAIL**. The [count record](core-attempt-counts.json)
contains the full dispatcher log line count and timeout count. The [390 px workspace](final-workspace-390.png),
[390 px upload preview](final-preview-390.png), [1280 px workspace](final-workspace-1280.png)
and [1280 px upload preview](final-preview-1280.png) show the main steps.

The upload stages are [preparing at 390 px](final-upload-preparing-390.png),
[ready at 390 px](final-upload-ready-390.png), [uploaded at 390 px](final-upload-390.png),
[preparing at 1280 px](final-upload-preparing-1280.png),
[ready at 1280 px](final-upload-ready-1280.png) and
[uploaded at 1280 px](final-upload-1280.png).

The core journey also saved these screenshots before it stopped:

- P3-13 at 390 px: [assistant](final-p3-13-live-fresh-assistant-390.png),
  [assistant refusal](final-p3-13-live-fresh-assistant-refusal-390.png),
  [paying group](final-p3-13-live-fresh-paying_group-390.png),
  [paying group refusal](final-p3-13-live-fresh-paying_group-refusal-390.png),
  [repeat headroom](final-p3-13-live-fresh-repeat-headroom-390.png),
  [stub chat](final-p3-13-live-fresh-stub-chat-390.png).
- P3-13 at 1280 px: [assistant](final-p3-13-live-fresh-assistant-1280.png),
  [assistant refusal](final-p3-13-live-fresh-assistant-refusal-1280.png),
  [paying group](final-p3-13-live-fresh-paying_group-1280.png),
  [paying group refusal](final-p3-13-live-fresh-paying_group-refusal-1280.png),
  [stub chat](final-p3-13-live-fresh-stub-chat-1280.png).
- P3-19 at 390 px: [action](final-p3-19-live-fresh-action-390.png),
  [category](final-p3-19-live-fresh-category-390.png),
  [change](final-p3-19-live-fresh-change-390.png),
  [refusal](final-p3-19-live-fresh-refused-390.png),
  [stub chat](final-p3-19-live-fresh-stub-chat-390.png).
- P3-19 at 1280 px: [action](final-p3-19-live-fresh-action-1280.png),
  [category](final-p3-19-live-fresh-category-1280.png),
  [change](final-p3-19-live-fresh-change-1280.png),
  [refusal](final-p3-19-live-fresh-refused-1280.png),
  [stub chat](final-p3-19-live-fresh-stub-chat-1280.png).

The stack was stopped with `down.sh --id 1`; the slot then reported free. Raw
service logs remain outside the repository as `dispatcher.log` and related log
files.

## Checks and code cleanup

| Check | Result |
| --- | --- |
| Expected starvation failures before their repairs | PASS |
| Final targeted regressions | PASS: four tests |
| Wider handler and worker checks | PASS: 96 tests in 13 files, 366.77 seconds |
| Repository typecheck | PASS, including package and dev-stack tooling |
| Event catalogue | PASS: 179 event types |
| Knip | PASS |
| ESLint on changed code | PASS: no warnings |
| Changelog check | PASS |
| Markdownlint | PASS |
| Web tests and build | NOT RUN: no web changes |

The repair shares one worker concurrency constant and reuses the database connector
and worker fixture. Database setup now has its own small module. Named pool settings
replace inline construction, and the old single-pool sizing helper was removed.
Shutdown attempts both pool closes and keeps their errors. No dependency, event or
business rule was added. Shipped code: 60 added and deleted lines.
