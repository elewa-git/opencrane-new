# Dispatcher database connections

Date: 9 December 2026.
Final product commit: `92c0274f71758eef19c2fc06efd3f5aba6aac7bb`.
Live-tested commit: `0bb812ef80f4d66877a0e8d6d70361c150c712df`.

Journey on a fresh dev stack: FAIL.
Final repair live qualification: NOT RUN. The requested single core journey was
attempted before the last repair and failed. It was not repeated.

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

## Live steps and observed results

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
   teardown. Its fresh-stack journey is NOT RUN under the single-core-run limit.

The [390 px chat](attempt-2-workspace-390.png) shows a completed reply and a stopped
partial reply. The [1280 px failure](attempt-2-chat-failure.png) shows the failed reply.

Raw files remain outside the repository: `startup.log`, `startup-second.log`,
`dispatcher.log`, `failure.log`, `last-error.log`, `test-red.log`,
`polling-red-corrected.log`, `isolation-cache-red.log` and `final-tests.log`.
The repository contains only this summary, small count files and selected screenshots.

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
