# Dispatcher database connections

Date: 9 December 2026.
Product commit: `96610dff19877d4f9fb11957dea22b592c8b6ee5`.

**Journey on a fresh dev stack: PARTIAL.** Standard startup checks and the core journey passed
on fresh secondary slot 1. The core ran once at 390 and 1280 px. The complete
dispatcher log contained **zero** `timeout exceeded when trying to connect`
lines in **352** lines. Connection sampling covered the complete core journey,
but missed early startup because the first sampler used the wrong database.
That missing interval is not a passing measurement.

## Findings and repairs

### Failed queue-settings reads

Installed pg-boss can swallow an error while loading queue settings during
startup. Its start promise then resolves with an empty cache, and pollers repeat
settings reads separately.

The regression in `a3c7af7a0` injected a failed settings read after queue creation
and the supported stop. Before the repair, startup resolved and poller registration
ran. The test failed because the original error was not reported.

The supplied database adapter now preserves errors during each pg-boss start.
The runtime throws the original error even when pg-boss swallows it. Workers and
readiness cannot start after that failure. The test checks one failed read, the
original error, no pollers and no readiness. No read retry or timeout increase
was added. Queue settings still load before polling starts.

### Combined connection budget

The regression in `83bb9fdc8` measured the configured pools and calculated a
combined limit of 255 connections before the repair. Its assertion against the
97 ordinary database slots failed. A chart regression also failed because worker
and OpenFGA replacements could overlap their old Pods.

Each handler now has one worker by default. Ordinary pools allow two connections.
Queue queries retain their separate four-connection pool, so reactions cannot
consume the connections needed to fetch and finish jobs. The pool-isolation test
fills every reaction connection and still fetches through the queue pool.

| Installed process | Maximum connections |
| --- | ---: |
| Dispatcher: 18 reactions, lasting lock, queue queries, content and Memory reads | 27 |
| Nine projection workers, including the Memory sidecar | 18 |
| Additional routine leadership pool | 2 |
| Server: member feed, catalogue, computers, ordinary reads and Memory reads | 10 |
| Model process | 2 |
| OpenFGA | 30 |
| Backup and check connections | 4 |
| **Combined bound** | **93** |

The default packaged PostgreSQL installation has a limit of **100 connections**,
with **three reserved for superusers**. It uses the same pinned PostgreSQL image
as this fresh stack and does not override that limit. The measured stack reported
those settings directly. OpenFGA's pinned service uses its
[30-connection default](https://openfga.dev/docs/getting-started/setup-openfga/configuration).
Backup queries run serially, and the backup stops application writers and readers
before dumping data. The four additional connections also leave room for checks.

Worker and OpenFGA Deployments use `Recreate`: old Pods stop before replacements
start. The server already uses that policy and contains the model process. The
chart regression checks these policies, nine worker Deployments and the separate
Memory container. A rolling replacement therefore cannot double these pools.
The shared pool helper and concurrency constant own the limits. No connection
acquisition timeout, polling interval, dependency or event changed.

## Fresh-stack run

I claimed secondary slot 1 after it stayed free and the one-minute load remained
below 8 for 196 seconds. No other secondary package was active. Slot 2 remained
the live pilot and was not used. The free stand-in model cost **0 cents**.

The commands were:

1. `infra/dev-stack/claim.sh --id 1`.
2. `APPROVAL_JOURNEY_ONLY=1 nice -n 10 infra/dev-stack/up.sh --fresh --id 1`.
   `DEV_STACK_ID=1` and the required Zitadel key-file reference were supplied.
   The switch separates standard startup from the one core run below.
3. `nice -n 10 infra/dev-stack/status.sh --id 1`.
4. `nice -n 10 infra/dev-stack/journey.sh --id 1`, with the startup-only switch absent.
5. Save logs, count results and screenshots; check status again.
6. `nice -n 10 infra/dev-stack/down.sh --id 1`.

Slot 1 reported free after teardown.

The core ran from **19:16:28 to 19:31:36 UTC**. It returned status 0.

| Check | Result |
| --- | --- |
| Owner bootstrap and OpenFGA owner permission | PASS |
| Managed stand-in provider setup | PASS |
| Website readiness, listeners and service health | PASS |
| Zitadel sign-in, logout CSRF, wrong organisation and expired session refusals | PASS |
| Member join through HTTP, PostgreSQL, OpenFGA and WebSocket | PASS |
| Personal Memory grant after welcome completion | PASS |
| Chat, streamed reply, reload and Stop at both widths | PASS |
| PDF scan, text extraction, previews and upload refusals at both widths | PASS |
| Live computer viewer and removal at both widths | PASS |
| Suspended computer wake and Pod replacement with retained disk | PASS |
| Integration access checks | PASS |
| Private action history, organisation metadata and refusal checks at both widths | PASS |
| Paying-group and assistant spending ceilings, reload and refusals at both widths | PASS |
| Token boundary, process-log checks and sign-out/reauthentication | PASS |
| Members and MCP catalogue replay verification | PASS |
| Dispatcher connection-timeout lines | PASS: 0 of 352 log lines |
| Complete core connection sampling | PASS |
| Complete startup connection sampling | PARTIAL: initial interval missing |
| Separate long-chat approval and Phase 4 journeys | NOT RUN: outside the core scope |
| Live packaged journey | NOT RUN |

The existing runner reported one upload retry at each width and zero preview
retries. There was no second core run, reinstall, timeout change or weakened
assertion. The upload retry counts are recorded in the small result file.

### Measurement correction

The first sampler used the old Compose container name and read aggregate counts
from the owner's local database. Those read-only probes were stopped and their
samples discarded. They did not read application rows or change application state.
The corrected target was checked against the dispatcher's slot 1 database endpoint.
It was attached before the core journey started.

The corrected sampler collected **1,031 samples** from **19:14:25.843 to
19:31:58.786 UTC**. Its loop paused for half a second between queries. Including
command overhead, the median interval was **0.977 seconds** and the longest was
**4.074 seconds**. The sampled peak was **53 client connections**, including the
sampler's own connection, at **19:18:09.583 UTC**. Counting PostgreSQL background
processes too gave a peak of **58 rows** in `pg_stat_activity`.

The harness rule forbids reinstalling for a harness mistake. I retained the same
fresh install, corrected the sampler and ran the remaining core steps once.
Early-startup coverage remains PARTIAL; it was not inferred from the later peak.
An exception for a new fresh start was requested but had not been granted.

The [result counts](fix1-counts.json) record the product commit, measured settings,
coverage, peak, retries and timeout count. Raw files stay outside the repository:
`connections.csv`, `discarded-wrong-instance-connections.csv`, `startup.log`,
`core.log`, `dispatcher.log`, `status-final.log`, `down.log` and the saved service logs.

### Screenshots

| Step | 390 px | 1280 px |
| --- | --- | --- |
| Completed reply and stopped partial reply | [Chat](fix1-workspace-390.png) | [Chat](fix1-workspace-1280.png) |
| Uploaded PDF preview | [Preview](fix1-preview-390.png) | [Preview](fix1-preview-1280.png) |
| Conversation access revoked | [Refusal](fix1-conversation-revoked-390.png) | [Refusal](fix1-conversation-revoked-1280.png) |
| Private action history refusal | [Refusal](fix1-p3-19-live-fresh-refused-390.png) | [Refusal](fix1-p3-19-live-fresh-refused-1280.png) |
| Paying-group spending refusal | [Refusal](fix1-p3-13-live-fresh-paying_group-refusal-390.png) | [Refusal](fix1-p3-13-live-fresh-paying_group-refusal-1280.png) |
| Assistant spending refusal | [Refusal](fix1-p3-13-live-fresh-assistant-refusal-390.png) | [Refusal](fix1-p3-13-live-fresh-assistant-refusal-1280.png) |

## Source checks and cleanup

| Check | Result |
| --- | --- |
| Failed startup read, connection budget and replacement-policy regressions before repair | PASS: expected failures observed in test-first commits |
| Focused pool, gateway and routine leadership checks | PASS: 49 tests in seven files |
| Repeated changed checks, including the runtime suite | PASS: 25 tests in six files, then 20 tests in three files |
| Additional server, conversation and Memory checks | PASS: 40 tests in seven files |
| Chart replacement regression | PASS twice |
| Complete chart-render file after updating the expected replacement policies | PASS twice: 284 tests per run |
| Delayed owner-addition ordering with two explicit workers | PASS twice |
| Repository, package and dev-stack typecheck | PASS |
| Event catalogue | PASS: 179 event types |
| Knip | PASS |
| ESLint on changed TypeScript | PASS: zero warnings |
| Changelog and Markdownlint | PASS |
| Public privacy and secret scans before push | PASS |
| Full root test suite | NOT RUN |

The initial wider run had three expiry-test failures because those tests relied
on two default workers. Their setup now requests two workers explicitly, keeping
the concurrent expiry scenario and every original assertion. All 18 runtime tests
then passed twice. The other 40 tests in that wider run passed.

CI also found an ownership-ordering fixture that held one owner-addition job
while expecting another job to finish. The one-worker default makes that
scenario impossible. Its setup now requests two workers explicitly. The timeout
was reproduced before this correction, and the test then passed twice. Every
access, ownership and replay assertion remains unchanged.

The first CI checks run found the package README one line over its size limit.
Removing a redundant introductory sentence fixed the check. The next CI run
found that the chart comparison still expected the old replacement policies.
Its expected resources now include `Recreate` for workers and OpenFGA; the full
resource comparison remains unchanged. All 284 chart-render tests then passed
twice. No product code changed after the core run.

The cleanup moved database execution into a small named method, retained the
existing transaction routing and shared the ordinary pool limit across readers.
README sentences and diagrams describe the new limits. No access, money or memory
check was weakened. The PR remains a draft.

## Earlier evidence

The earlier final-source run at `db4b8cb917e8be69313774b6aebae4eb9d3271e7`
failed with five dispatcher connection timeouts. Its incomplete core result did
not pass. Earlier runs had 55 and nine matching lines before pool separation.
The [older count record](core-attempt-counts.json) remains as historical evidence.
Those results do not qualify this repair.

The earlier test-first commits reproduced held-reaction starvation, slow empty
polling, cold settings reads and a full reaction pool refusing queue queries.
The separate query pool is retained and its real PostgreSQL isolation checks pass.
