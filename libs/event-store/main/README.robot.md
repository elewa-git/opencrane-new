# Event store

## Append results

The [receipt values](../receipts/README.robot.md) name the public status
and the evidence found during recovery. Only retry a confirmed conflict
after checking the original state and access within the same deadline.

## Event records

Import `envelope` from `@opencrane/event-store/model-event`, the store type
from `@opencrane/event-store/jetstream` and `readFirstEvent` from
`@opencrane/event-store-reads-positions/first` when checking a stream's first record.

Supply plain `EventPayload` fields from `@opencrane/events-definitions/types`.
Convert dates to the format required by the event. Functions and class
instances such as `Date` cannot be stored in those fields.
`envelope` checks the selected event's required fields through
`parseEventByType`. Keep `models` as both source
and system principal. The event and command share an ID, supplied or newly generated.
Use the supplied clock value when replaying a request with a known timestamp.

The existing `history(store, subject, silo, deadline)` reader starts at sequence one
and rejects events from other silos. For a conversation it adds only closure events
from the matching participation stream, using the same deadline and sorting by
log position. Keep new operations on bounded reads. The whole-stream check
counts both these reads and each call to this helper.

The [event writing package](../commands/README.md) owns `appendCheckedState`, which
checks the caller's state before each attempt. Only a
definite conflict followed by a new global position can lead to a retry. Keep
the event, stream position and original deadline across attempts. Return the
conflict when the caller's state changes or the global position stays the same.

The [NATS connection package](../nats/connection/README.md) owns `Clock` and `systemClock`.
`Clock` supplies monotonic milliseconds through `now()` and cancellable waits through
`sleep(milliseconds, signal?)`. `systemClock` keeps the existing real clock and timers.
`EventStore(client, manager, provisioningManager?, clock?)` exposes the selected clock
as read-only `store.clock`. `createEventStore(connection, clock?)` uses the same default.
Reads, append retries and summary catch-up share that clock. The exported
`readBeforeDeadline` defaults to `systemClock`; callers with a selected store pass
`store.clock` as its fourth argument.

Tests import `manualClock` and `natsFixture` from `@opencrane/nats-broker-fixture`.
`manualClock(started = 0)` returns `now`, `sleep` and `advance(milliseconds)`.
Advancing time wakes sleeps whose target time has arrived; cancellation removes a
pending sleep. `natsFixture({ clock })` uses it for both command and reader stores.
The fixture keeps real time unless a test supplies a clock.

For people, read [README.md](README.md) first.

`@opencrane/event-store` owns the JetStream adapter for the silo's `EVENTS`
stream. Commands supply an authorised, validated decision; this package
validates its event contract and performs one conditional append. It does
not authorise people or write projection state.

The [event writing package](../commands/README.md) owns `serverEvent(fields)`,
which uses `EventSource.Server` (`opencrane-server`).
The [Models writer](src/model-event.ts) uses `EventSource.Models` (`models`)
and checks the payload against the event registry. Both names come from
[`@opencrane/events-envelope`](../../events/envelope/src/envelope.ts).
The `ServerEventFields` type for `serverEvent` requires `silo`, `subject`, `type` and `data`.
Optional `id` and `time` default to a random UUID and the current ISO timestamp;
`correlation` defaults to an empty object. It leaves absent `principal` and
`commandId` out, and preserves supplied values, including fixed ids and times.
It does not validate; the append contract still owns validation. Existing records
spread into its input retain their other fields for saved-event comparisons.

## Choose an Event Store import

Import each operation from the package that owns it.
The `@opencrane/event-store` root has no runtime or type export. Its separate paths let
readers use the event contract without loading the NATS connection.

- [`@opencrane/event-store/contract`](src/contract.ts) supplies `StoredEvent` and subject checks.
  `decodeEvent` reports invalid records or a different subject with
  `invalidStoredEventMessage`. Bad JSON still throws `SyntaxError` before validation.
- [`@opencrane/event-store/models/append-command`](src/models/append-command.model.ts) supplies
  `AppendCommand`.
- [`@opencrane/event-store/models/append-result`](src/models/append-result.model.ts) supplies
  `AppendResult` and its recovery evidence, `AppendOutcome`.
- [`@opencrane/event-store/jetstream`](src/jetstream.ts) opens the store. It runs
  [`validateCommand`](src/append-checks.logic.ts) before each append.
- [`@opencrane/event-store/model-event`](src/model-event.ts) builds an event from the Models writer.
- [`@opencrane/event-store/event-history`](src/event-history.ts) reads an entire stream
  and is subject to the whole-stream read check.
- The [event writing package](../commands/README.md) supplies
  [`@opencrane/event-store-commands/server-event`](../commands/src/server-event.ts) for server events.
  [`@opencrane/event-store-commands/append-checked-state`](../commands/src/append-checked-state.ts)
  rechecks state after a conflict.
- The [NATS connection package](../nats/connection/README.md) supplies
  [`@opencrane/event-store-nats-connection`](../nats/connection/src/nats-connection.ts)
  for clients that also need the underlying NATS connection.
  [`@opencrane/event-store-nats-connection/clock`](../nats/connection/src/clock.ts) supplies the process clock.
- The [single event reads package](../reads/positions/README.md) supplies
  [`@opencrane/event-store-reads-positions/first`](../reads/positions/src/read-first-event.ts)
  to check a creation record.
  [`@opencrane/event-store-reads-positions/at`](../reads/positions/src/read-event-at.ts) reads one saved position.
- The [history summaries package](../reads/summary/README.md) supplies
  [`@opencrane/event-store-reads-summary`](../reads/summary/src/stream-summary.ts) and
  [`@opencrane/event-store-reads-summary/positions`](../reads/summary/src/snapshot-positions.ts)
  to check positions without loading a conversation.

The application that opens a connection must close it during shutdown.

```ts
import { connectEventStore } from '@opencrane/event-store/jetstream';

// NATS_URL, NATS_CA_FILE, NATS_CERT_FILE, NATS_KEY_FILE,
// NATS_NKEY_SEED_FILE and NATS_INBOX_PREFIX are required.
const { store, close } = await connectEventStore();
await store.ensureStream({ replicas: 1 }); // Local tests; production defaults to R3.
const history = await Array.fromAsync(store.readStream('member-alice'));
// Decide a command from history, then append({ event, expectedSequence }).
await close();
```

Process entrypoints call `connectEventStore(env = process.env)`, which returns
`{ store, close }` and keeps the NATS SDK inside this adapter. It does not create
or alter `EVENTS`; provision the stream separately. Call `close()` on shutdown.
`connectNats(env)` supplies the same authenticated TLS connection to the dispatcher.
Use the role-specific certificate described in [ADR 0005](../../../docs/adr/0005-nats-access.md);
missing file paths fail closed and credentials in URLs are rejected.

Envelope subjects retain the catalogue's `member-alice` format. The adapter
maps the registered stream prefix to `ev.member.alice`; ids may contain further hyphens,
but no dots, whitespace or NATS wildcards. Event types must use their
registered stream prefix. Conversation and participant event data must name the same
conversation as the subject. New group creations allow at most 97 people, including
the creator. New participant ids follow the member-id format; stored events keep
the earlier parsing rules. `commandId` and `principal` are required for
appends, including an explicit system principal for system commands.
For `mcp.image_checked` and `mcp.image_scan_claimed`, `validateCommand` requires
principal kind `system` and id
`models`. Other principals return `rejected/invalid_event` before publishing.
This checks the event contract; separate process credentials remain issue #432.
New `memory.written` appends require version 1. These writes and version-1
`memory.corrected` appends share the same scope and key checks. The scope id must equal SHA-256
of JSON `[silo, scopeKind, ownerId]`. A mismatched owner, kind or silo is rejected
before writing. The key reference must equal `key:` followed by the SHA-256 hash
of JSON `[silo, scopeId, scopeKind, ownerId, memoryId, revision]`. Repeated
dependency memory-id/revision pairs are refused by the event parser before append.
Reads still parse unversioned
memory events so their unknown ownership can stay quarantined during replay.
`apps/ops/test/memory/memory-correction.test.ts` checks real append refusals for wrong
owners and key references, unchanged history after refusal, and a valid correction.

`append` returns `appended` with the global sequence, `conflict` for a stale
expected subject sequence, `rejected` for invalid input or an unrelated
duplicate id, or `unavailable` after bounded backoff. Timeouts and server
unavailability retry for ten seconds; its history reads share that deadline.
An optional append `deadline` uses `store.clock.now()` and can shorten that limit.
An expired deadline stops further attempts and returns unavailable. If a retry wait
uses all remaining time, append returns unavailable after that wait even when the
timer wakes a fraction early. It never shortens the wait to squeeze in another publish.
An optional append `signal` stops retry backoff and prevents further publishes after
cancellation, including when cancellation arrives during a history read or failed publish.
Cancellation returns unavailable. It cannot withdraw a publish already sent to NATS.
It preserves the original expectation: callers reload and revalidate on
conflict. Unexpected append exceptions return unavailable with the original cause.
Keep strings and native errors unchanged. With no reason, return an internal
error. For any other value, keep it as the `cause` of that error. Avoid reading
the value's prototype or converting it to text. Even a revoked proxy must leave
the caller with a receipt and the original `possiblyPublished` flag.
Read and provisioning exceptions still throw. The `unavailable.cause` is internal diagnostic data;
HTTP callers must expose only the status. An unavailable result can be
ambiguous: retry with the same command key.

An optional `checkAccess` runs the caller's existing access check inside each append
attempt. The store samples the global log position before this check and uses the
existing conditional publish headers to require that position and the expected subject
position together. A supplied `expectedGlobalSequence` stays stricter and is not replaced.
Account creation accepts that supplied position, so OAuth confirmation can use its
completed access check without starting another snapshot inside the append.
`snapshotPositions(store, positions, deadline)` captures one global log position. It then
asks for the first event after each supplied subject position. Only an event at or
before the captured global position means that subject changed in the snapshot.
The log never deletes events, so later replies cannot change this answer. A final
global position read refuses any change while these subject reads were in progress.
A caller that acts on the check
must use that global position in a conditional append. The append can also use
`checkAccess`, which samples a global position before calling the check and makes
the publish conditional on it. This refuses unrelated concurrent writes too.
An event saved between this check and publication produces a conflict. The caller must
reload and revalidate; this conflict is not retried internally. A failed access check
returns `unavailable` with its cause. It cannot prove whether an earlier publish with a
lost reply was saved, so callers must retain their recovery records. An expired deadline
also keeps the existing unavailable result.
The original deadline is checked again after the callback. Callers supply only the small
access-stream check, with history already read. No callback or access data enters the event.
`../../../tests/integration/event-store/writes/test/append.test.ts` covers a change between checking and publication and expiry during
checking. The production memory route covers revoked grants and disabled assistants.

Reads retry only transient unavailable errors with jittered exponential backoff
capped at 500 ms, for at most one second per NATS read. Each request keeps its
250 ms timeout.
`readEvent(sequence, deadline)` reads exactly one global position and refuses a
missing record. It lets readers check a table’s saved event number against the log.
`readStream(subject, fromSequence, deadline, includeConversationCloses, throughSequence)`
and `head(subject, deadline, includeConversationCloses, signal)` accept
an absolute `store.clock.now()` deadline. An earlier caller deadline stops retries
and rejects late replies. Reads still throw when their bound expires, and other
service errors throw immediately. `isEventStoreUnavailable(error)` identifies
the same transient NATS failures without exposing SDK types to callers.
A failed authority read proves neither permission nor denial;
it must never extend a caller's existing permission lease. A failed subscription
batch cancels its sibling reads so they cannot keep retrying after the failure.
`readBeforeDeadline(read, deadline, signal, clock)` is also exported for callers that
must stop waiting for a pending read or connection. Its signal and absolute
deadline bound the caller's wait. Callers must still stop any late side effects
in the work they started.

An optional `expectedSubject` can select the event's whole category, such as
`member-*`, instead of its entity. `expectedSequence` then checks the latest
sequence across that category in the same native conditional publish. Only the
event's own subject or category is accepted. Bootstrap uses zero across all
member streams, which also contain identity bindings, to require a fresh silo.

By default, command identity is checked in entity history before every attempt
and again after a conflict. It is scoped to silo, commandId, principal kind/id and
subject. Reusing a key returns the earlier sequence even if the caller supplies
new event data. These default history searches grow with the entity's history.

`historyChecked: true` skips the search before publishing, including on retries.
The caller must have checked every event on the event's own subject up to
`expectedSequence` and found no earlier copy of that command. Any other supplied
value is rejected as `invalid_event`. These callers opt in:

- `BudgetActor` replays the budget stream. Ordinary commands use new random ids;
  `configure` checks caller-supplied command ids separately.
- `recordReport` checks the chat summary's report position for that computer and
  report sequence, through the copied stream position.
- `turnCommand` checks the computer summary's start command keys (principal kind,
  principal id and command id). A close is written only when no close exists for
  the turn. A repeated start returns without an append, including after the
  120-second NATS duplicate window.

After a conditional refusal (10071 or 10164), this mode searches the event's own
subject only from `expectedSequence + 1`. It returns the first matching copy's
position, or `conflict` if none exists. A lost reply or racing attempt cannot
store another copy: retries keep the original expected position. The normal
path makes one publish and no history reads. A refusal reads only later events.
Both modes keep the same Msg-Id and conditional headers. Duplicate
acknowledgements still check the saved event with `sameCommand`.
Decision audits also opt in. Each uses a new command id and a new decision stream
at position zero, so there is no earlier matching request to find.
No separate ledger or duplicate window determines command success.

`readStream(subject, fromSequence)` is a finite snapshot through the head
observed on entry; `fromSequence` is an inclusive global position.
`readEventAt(store, subject, sequence, deadline)` returns the first row only when
its global position equals `sequence`; it returns `undefined` for a gap or missing
row. It reads at most one row and keeps the caller's absolute deadline.
Read subjects may select a category, such as `member-*`; appends still require an entity.
`subscribe(fromSequence, signal)` reads exact global sequences from the caller's
SQL checkpoint, with no durable consumer cursor. Historical reads fetch at most
64 messages concurrently and yield them in global order; abort stops retries and
is checked before each yield. Authority scans no longer wait for each event's network round trip
before requesting the next.
It polls the live tail every 100 ms;
break or abort to stop it. Read-ahead cannot change the next subscription's position.
A live projection worker passes its shutdown signal to `head` when it asks for
the latest global position. Cancellation stops waiting for a pending response
and cancels any further attempts. The SDK may still finish its current request.
Provision EVENTS and the dispatcher
with `npm run provision`; see [ADR 0005](../../../docs/adr/0005-nats-access.md).
`ensureStream` verifies file storage, replicas and unlimited retention and
refuses incompatible configuration. Deletion/purge are disabled; payload
forgetting needs a separate qualified design. Callers supply credential file paths
and own connection shutdown; one connection serves one silo.

`createEventStore` uses the SDK's normal five-second management request timeout
for its initial account check and for `ensureStream`'s lookup and creation.
Creation waits for NATS to reply and does not retry. A timeout can mean the stream
was created without its reply reaching the caller; rerunning provisioning checks
the stored configuration. Event reads and publishes still use 250 ms requests,
with their existing overall deadlines. Both managers use the same connection.
Direct `new EventStore(client, manager, provisioningManager = manager)` callers
own those managers' timeouts.

## Dated MCP catalogue evidence

Dated MCP snapshots are checked with `validateMcpCatalogue` before append. The saved
accepted tool count must match the complete tool list. Each definition supplies its own
name, annotations and SHA-256 revision. The catalogue digest is calculated from these
checked names and revisions. A nested changed catalogue must also match its event's
server id and new digest. Old undated records still parse; policy reads keep them blocked.
The event parser requires the exact `mcp-<serverId>` subject for all MCP records.

## First event and saved upper positions

The optional fifth `readStream` argument is an inclusive global upper position. A read
never returns an event after it, even when the stream has grown. Omitting it preserves
the existing finite snapshot behaviour.

`readFirstEvent(store, request)` checks one creation event's silo, subject and type.
An indexed position bounds its first read; callers without an index discover only one
row. Later callers reuse the saved first position and recheck the actual event and id.
The cache retains only positions and ids for at most 64 streams per store instance.
It caches no membership, permission result or event content. `FirstEventRefused`
distinguishes an invalid creation from an event-store outage.

## Stream summaries

`readStreamSummary(store, silo, subject, kind, deadline, take)` keeps facts in
memory for one store instance, kind name, silo and subject. `SummaryKind` supplies
`name`, `keep`, `empty()` and `add(summary, row)`. Names must identify one summary
shape; `keep` is a positive entry limit. The least recently used entry is dropped
when that limit is exceeded. An optional `budget: { limit, size(summary) }` also
bounds the combined size of all entries of a kind. Its size function must be
quick and count every growing part of the summary. The growing chat and computer
kinds estimate bytes from measured costs. After every catch-up, including a failed
partial read, the helper drops least recently used whole entries until their
combined size fits. If the entry just read exceeds the entire budget, only that
entry is dropped. Other streams stay warm.
The current call and already queued calls still finish on their entry and return
complete facts; eviction never removes an individual refusal fact. A dropped
entry rebuilds from sequence 1. Active catch-ups and returned copies are outside
this retained-cache budget.

`NODE_DEBUG=opencrane-summary` uses Node's debug log to report each read starting
from sequence 1, with its kind, stream and silo. These lines help count rebuilds
without retaining another history or changing normal application logs.

Each call queues its own catch-up, starting after that call began. It reads from
the last added global position plus one to the head observed by `readStream`.
Calls on one entry run in order, so they never add an event twice. A wrong-silo row
throws `WrongSiloError` before `add`. `add` must check before changing facts and
leave them unchanged if it throws. The saved position advances only after `add`
succeeds. An interrupted read keeps the events it already added.

`take` runs in the same queue slot after the catch-up reaches its head. It copies
needed facts into a plain result; callers must never retain the mutable summary.
A partial or failed catch-up never runs `take`. Every access check gets its own
fresh catch-up, including when a previous call is still reading.

The caller's deadline uses absolute `store.clock.now()`. On expiry, the caller
receives the same NATS `TimeoutError` as a stream read. Catch-up continues with a
deadline of at least ten seconds from its start, or the caller's later deadline.
`Infinity` stays unlimited. Background failures have error handlers and release
the queue so another call can continue from the saved position.

### Backup and restore

Summaries assume saved events only grow. A backup restore can move the event log
backwards. The server and models processes must restart after every event-store
restore, before serving traffic. This clears all summaries and rebuilds them from
sequence 1. The Phase 5 restore drill must include these restarts, alongside
rebuilding projection checkpoints. Skipping the restarts can keep a suspended or
lost computer allowed by stale facts. No summary is stored in a backup or in SQL.

## Stream configuration

Every field in NATS JavaScript 3.4.0's `StreamConfig` has a decision below;
the type checker requires a decision when the SDK adds a field. Creation
sets required values and disabled features explicitly. Verification accepts
omitted server defaults where stated and never repairs an existing stream.

| Fields | Compatible values and reason |
| --- | --- |
| `name`, `subjects` | `EVENTS`, exactly `["ev.>"]`; one silo event log. |
| `storage`, `retention` | `file`, `limits`; durable history independent of consumers. |
| `num_replicas` | Requested 1, 3 or 5; default 3. |
| `max_consumers` | `-1`; no stream limit on projection consumers. |
| `max_msg_size` | `-1`; event schemas do not share a maximum encoded size, so no finite stream limit is safe. Server/account payload limits still apply and must be provisioned separately. |
| `max_msgs`, `max_bytes`, `max_msgs_per_subject`, `max_age` | `-1`, `-1`, `-1`, `0`; never expire history. |
| `discard`, `discard_new_per_subject` | `old`, false (or omitted); discard never applies with unlimited retention. |
| `deny_delete`, `deny_purge`, `sealed`, `no_ack` | true, true, false, false; retain history, allow writes and require acknowledgements. False may be omitted. |
| `duplicate_window` | Exactly 120 seconds in nanoseconds; stable message-id collision detection. Command retries also use stored history beyond this window. |
| `republish`, `subject_transform`, `mirror`, `sources` | Absent; no extra delivery, subject changes or imported events. |
| `allow_rollup_hdrs`, `allow_msg_ttl`, `subject_delete_marker_ttl` | false, false, `0` (or omitted); no replacement, expiry or generated deletion markers. |
| `allow_msg_counter`, `allow_msg_schedules`, `allow_atomic`, `allow_batched` | false (or omitted); ordinary single-event appends only. |
| `persist_mode` | `default` (or omitted); do not opt into asynchronous persistence. |
| `consumer_limits` | Absent, empty, or both `inactive_threshold` and `max_ack_pending` zero; no stream-level restrictions on consumers. |
| `first_seq` | Omitted, `0` (server default) or `1`; start the log at sequence 1. |
| `mirror_direct` | false (or omitted); this stream is not a mirror. |
| `allow_direct` | Either value or omitted; the adapter uses the management read API. |
| `compression` | Omitted, `none` or `s2`; lossless storage choice. |
| `description`, `metadata`, `placement` | Any valid values or omitted; labels and replica placement do not change event semantics. |

## Tests and dependencies

`@opencrane/nats-broker-fixture` exports `appendEvent(store, options)`. Required
named fields are `silo`, `subject`, `type` and `data`. It uses `event` defaults,
generates an id unless supplied, reads the subject's latest position and requires
an `appended` result. It returns `{ event, sequence }` and applies no projections.
Optional named fields retain the default from `event` when omitted:

- `id` supplies the event identifier instead of generating one.
- `source` supplies the service that produced the event.
- `principal` supplies the person or system responsible for the event.
- `time` supplies the event timestamp.
- `commandId` supplies the command identifier independently of the event identifier.

Other envelope fields cannot be overridden. Pass each supported field by name;
never spread a whole envelope into the options. Tests needing other fields build
and append that event locally, keeping their fixture-specific checks there.

Root `npm test` fetches the pinned test server automatically after `npm ci`.
OpenSSL must be on PATH to generate a fresh test CA and one-day certificates.
The [NATS identity package](../nats/identity/README.md) defines user identities and peer roles
in its [certificate setup](../nats/identity/src/certificates.ts).
The [shared issuer](../../secrets/certificates/README.robot.md) prepares the request
for each service. Import it directly from `@opencrane/secrets-certificates/issue`.
[Ops](../../../apps/ops/src/provisioning/openssl.ts) starts OpenSSL for setup. The
[test helper](../../../tests/fixtures/nats-network/test/certificates.ts) runs it separately and caches credentials between fixtures.
The issuer gives OpenSSL absolute paths inside the supplied private directory.
Import [`NatsFixtureOptions`](../../../tests/fixtures/nats-broker/test/fixture/options.types.ts) directly from
`@opencrane/nats-broker-fixture/types` when a helper needs the fixture settings.
The optional `budgetSilo` setting creates a new authority for this fixture,
even if `freshCertificates` is false. [The two extra users](../../../tests/fixtures/nats-network/test/fixture/budget.ts)
each have a client certificate, TLS private key and NKey seed. Obtain their
settings from `fixture.env('budget')` and `fixture.env('administrator')`.
Reject invalid silo identifiers before creating files. Only the temporary copy
of `nats.conf` changes. Installation and cluster configurations stay unchanged.

### Isolated Budget writer

[`budgetWriterRole`](../nats/identity/src/budget-role.ts) from `@opencrane/event-store-nats-identity/budget-role`
accepts one silo id. Its returned function needs the original
[NATS configuration](../../../infra/nats/nats.conf) and two fresh public NKeys
for the Budget writer and stream administrator. It returns new configuration
text. The caller owns the private seeds and TLS files. The function refuses
a shared key or a missing, duplicate or previously changed command block.
Only the disposable fixture selects this profile.

| Operation | Exact NATS subjects allowed for the test user |
| --- | --- |
| Append | `ev.budget.<silo>` |
| Read | `$JS.API.INFO`, `$JS.API.STREAM.INFO.EVENTS`, `$JS.API.STREAM.MSG.GET.EVENTS` |
| Subscribe | `_INBOX.budget.>` |

The read services can return other records in the installation's EVENTS
stream. They support membership checks and replay. The restriction to the
budget stream applies to writes. [Broker tests](../nats/identity/test/security.test.ts) require
permission violations for unrelated subjects and management operations.

The ordinary command user can read the same events and publish to `ev.>`
except `ev.budget.>`. It can use `$JS.API.STREAM.SNAPSHOT.EVENTS` and
`$JS.SNAPSHOT.ACK.EVENTS.>` for backup. Keep `_INBOX.command.>` replies and
the single-token `_INBOX.*` snapshot inbox. NATS can accept `_INBOX.>` because
that pattern includes the snapshot inbox. Explicit denials for `_INBOX.budget.>`
and `_INBOX.administrator.>` filter both private replies. The test sends three
replies and checks that the command subscriber receives only its own.

The administrator can use the same three read services to check the log.
It can publish to `$JS.API.STREAM.CREATE.EVENTS`, `$JS.API.STREAM.RESTORE.EVENTS`
and `$JS.SNAPSHOT.RESTORE.EVENTS.>`. Only `_INBOX.administrator.>` carries its
replies. Neither writer can create or restore the stream. None of these users
can delete, purge or reconfigure it. Close the administrator connection after
creating the test stream. The [native restore test](../../../infra/package/pilot-restore-events.test.ts)
takes a snapshot through the command user, restores it as administrator on
a fresh server and reads the original budget event back as the command user.
Installed services still use their original command role.

`natsFixture()` shares one pending certificate generation in its loaded test module.
It keeps the generated files in memory and copies them into each fixture's private
directory with mode `0600`. Changing or removing those copies cannot change later
fixtures. Each fixture still has its own NATS server, port and JetStream storage.
`natsFixture({ freshCertificates: true })` generates a separate CA and credentials
for trust refusal tests. The test helper generates fresh credentials for each
direct `certificates(directory, days)` call. The development stack supplies
the Ops launcher and requests 30-day certificates.
The [test helper](../../../tests/fixtures/nats-broker/test/testing.ts) offers `shortenDuplicateWindow(connection)`
for the [OAuth recovery checks](../../../tests/integration/models/README.robot.md#oauth-recovery-tests-under-load).
Call it only on a fresh fixture before publishing the first event. It changes
that broker's duplicate window to 100 ms. The [clock test](../nats/connection/test/clock.test.ts)
verifies the ordinary 120-second window remains on a second broker.

Test stream creation uses the production provisioning timeout without a fixture retry
or sleep. A failed creation closes the fixture before throwing.
The provisioning test holds real stream lookup and creation replies past 250 ms
with a paused TCP proxy and a controlled timer. Each case then creates a usable log.
It also checks that a server which never replies times out at five seconds.
To test the whole event store domain, run `sh scripts/fetch-nats.sh`, then
`nice -n 10 npx vitest run libs/event-store tests/integration/event-store tests/fixtures/nats-broker tests/fixtures/nats-network tests/fixtures/nats-cluster`.
The integration suites cover [clusters](../../../tests/integration/event-store/cluster/README.md),
[recovery](../../../tests/integration/event-store/recovery/README.md) and [writes](../../../tests/integration/event-store/writes/README.md).
Tests launch random-port NATS servers
and prove conditional races, scoped retries, ordered reads, restart/outage
bounds and native snapshot/restore idempotency. `@opencrane/nats-broker-fixture`
is test infrastructure only. Its `countReads(store)` helper wraps the instance's
`readStream`, including append's internal searches. Calls record subject,
fromSequence and yielded rows; `clear()` starts a new measurement.
`expectNoWholeReads(calls, largestAllowed = 20)` refuses reads from sequence 1
or earlier that yield more than the allowed rows. This helper does not count
whole-log reads through `subscribe`. Security tests prove command/reader/excluded roles,
unknown and missing credentials, plaintext and wrong-CA refusals. The pinned NATS server is 2.15.0; both downloaded
platform archives have fixed SHA-256 checksums.

The [history summaries package](../reads/summary/README.md) owns `peekStreamSummary`.
It returns an already read prefix only when its saved position reaches
the requested position. It starts no history read. Gateway decisions use this to refuse
large projection gaps while a separate summary catch-up runs.

The stream summary tests cover replay, queued freshness, store/kind/silo
separation, eviction, caller timeouts, retained progress and background errors.

Dependencies: `@opencrane/events`; NATS JavaScript packages 3.4.0 and
nats-server 2.15.0 are Apache-2.0. Licences were checked at introduction.
See the [event catalogue](../../../docs/architecture/events.md) and
[plan](../../../plan.md#event-driven-core). TLS/account isolation passes against real R1 servers. Live R3 elections with this
configuration and a fresh silo installation remain unqualified.

The [cluster suite](../../../tests/integration/event-store/cluster/README.md) uses the production cluster configuration with three
disposable pinned servers. It holds each chosen port with `reservePort()` during
certificate setup, then releases that peer's ports immediately before starting it.
The holding listener closes incoming probes so early route attempts cannot delay
its release. The ordinary `freePort()` API still releases its port before returning.
`ports.test.ts` checks both exclusive use while held and successful reuse after release.
Setup waits for all three pooled routes and the dedicated
`$SYS` route between each pair of servers. Seeing both peer names is not enough:
the system route carries cluster information and the pooled routes carry requests.
It polls the built-in metadata health check and `/jsz` on each server for at most
20 seconds. Every server must report storage statistics and a named metadata leader.
The leader's own report must list all three distinct fixture peers as current and online.
Followers only track their link to the leader, so their reports cannot establish
whether the other follower is current. Expiry reports both the queried server's last
metadata and the leader's last metadata, with each server's name.
Each HTTP request shares a one-second limit with the other requests in that poll,
or the time left before the deadline, whichever is shorter.
NATS can report metadata readiness before receiving the peer statistics needed for
stream placement. The HTTP reports do not expose the leader's cached placement statistics for other
servers. `cluster-stream.ts` therefore polls real creation only for API error 10005, status
400, with the exact description `no suitable peers for placement, peer offline`.
The placement wait lasts at most 20 seconds and reports the last typed refusal.
An unanswered creation request also stops at that deadline; its result stays unknown.
Other errors, including timeouts with an unknown creation result, throw immediately.
After creation, setup waits for the stream leader and two current, online replicas
before any route probe. `cluster-stream.test.ts` checks the selective wait and
immediate propagation of other errors, including an incompatible replica count.
The first test repeats the route and stream-copy checks before a route probe.
`completeRoutes` polls each server's real `/routez` response every 25 ms for at most
20 seconds. Each response must contain exactly three pooled routes and one `$SYS`
route for each of the other two peers. It compares sorted lists, so repeated pooled
routes remain required. Missing, extra and wrong-account routes fail with the last
actual list and the complete expected list. A complete first response returns at once.
Each HTTP request is limited to one second or the remaining route deadline.
Request timeouts retry within that same deadline and retain the last route list.
Other request errors still fail immediately before the deadline.
`route-readiness.test.ts` advances a controlled clock to check a late eighth route,
a route arriving after ten seconds, the exact deadline, missing pooled or system
routes, extra routes and wrong accounts. It also checks that a monitoring request
which expires at the route deadline reports the last actual and expected lists.
`ready()` gives each peer its own route wait, followed by its metadata health wait.
The earlier shared ten-second retry could expire while a later peer was still connecting.
Setup waits at most twenty seconds per peer for complete routes and twenty for metadata,
then twenty seconds for placement and five for current stream copies. These waits poll real state and finish
as soon as it is ready; they do not add a fixed startup delay.
Failed peer startup waits for process output to close before classifying a missing
trust file. A process exit can arrive before its final error output under load.
Startup errors stay private; listener collisions get a fixed error without port or path data.
It checks route authentication, a leader with two current
replicas, conditional append, stale-position refusal and PostgreSQL member replay
through the projection identity. It also checks publish refusals and rejects R3
verification of an existing R1 stream without changing it. It requires
`PG_TEST_URL` for a throwaway PostgreSQL database; missing setup is not skipped.
See [cluster settings](../../../infra/nats/README.robot.md) for trust rules and limits.

`chat-state-<memberId>` maps to `ev.chat-state.<memberId>`, including category reads.
Preference parsing binds the human principal to that member id. Access checks remain the caller's job.

`expectedGlobalSequence` is allowed only for `ownership.seeded`,
`provider.managed_calls_drain_set`, `provider.managed_calls_enabled` and
`mcp.configuration_observed` and `conversation.child_result_published`. A drain command captures the global position
before loading provider configuration and spending mode. Its one append checks
both that position and the provider-category position. This refuses switch-on on
the budget stream between the command's last check and its append. Any other new
event also causes a conflict; the administrator can reload and try again.

Preference parsing binds the human principal to that member id. Access checks remain the caller’s job.

## Conversation closing writes

The server writes new `conversation.closed` commands to `participation-<conversationId>`.
The append adapter also accepts `conversation-<conversationId>` for older callers.
Both forms must match the data id and retain the same conditional append and retry rules.
Older closing events still parse and replay. Participant writes still require participation.
`../../../tests/integration/event-store/writes/test/conversation-command.test.ts` checks current and older appends and reads.

Conversation activity reads can pass `includeConversationCloses: true` in a summary kind,
or `true` as the fourth `readStream` argument. This uses one indexed NATS query,
`ev.*.<conversationId>`, and returns only the exact conversation's events and its
participation-stream closes. It never returns another entity's events or participant changes.
Ordinary stream reads and append positions keep their existing meaning.
The matching third `head` argument returns the query's latest candidate position.
An unrelated entity with the same id can advance that position, but cannot supply
activity or access facts. The activity reader filters these rows before making a decision.
Model decisions use this path for both their initial history and later changes.
They do not start another participation-stream read.

## Conversation creation and stream counts

`conversation.created` requires an empty exact conversation stream. An exact
conditional append must expect position zero. A category conditional append also
checks that the exact stream is empty before its category append; the category
condition refuses any intervening creation. Normal retries still return their
original result. A history-checked category retry reads only the first event to
recover a lost creation reply. Existing events remain readable and replayable.

`subjectCount(deadline)` reads `StreamInfo.state.num_subjects`. It does not request
a subject list or read events. Missing counts on a populated stream are refused.
The EVENTS retention checks disallow deletion, expiry and subject transformation,
so the count never drops and one saved logical subject corresponds to one NATS
subject. Member inventory compares this count with its rebuilt index to detect
new history before the worker processes it. `../../../tests/integration/event-store/writes/test/conversation-command.test.ts`
checks empty-stream creation, category checks and retries.

Switch-on captures that same global position before its incremental history reads.
It appends to `budget-<silo>` with `historyChecked`, checking both the budget
position and global position. A concurrent reservation, turn start, binding change,
drain cancellation or second switch-on therefore causes a conflict.

Tool publication receipts capture the global position before reading the server and
checking the current gateway preparation. Their append checks both the server and
global positions. A newer preparation on the gateway stream therefore refuses the
receipt atomically. Other concurrent writes can also refuse it; observation retries
from current records. This check does not change read access or call admission.

Child publication samples the global position before reading later result events.
Its parent append checks that position together with the parent stream position.
The server retries definite conflicts after reading new rows and checking result
validity and access again. The adapter performs no result or access decision itself.
The NATS publish regression inserts a loss immediately before sending the write and
requires a conflict with no parent entry. Read access checks stay unchanged.

## Shared test ports

Tests import `freePort` from `@opencrane/nats-network-fixture/ports`, supplied by the
[NATS network fixture](../../../tests/fixtures/nats-network/README.md).
Each Vitest worker uses 200 ports, starting at `20000 + VITEST_POOL_ID * 200`.
Workers 0 to 24 are supported. The helper skips `EADDRINUSE` and stops after
200 attempts. This keeps ports below 25000, away from the secondary dev stacks
at 25100 and 25200 and the Linux outgoing range starting at 32768.
Separate test runs can share worker ids, so listeners are checked before use.

## Process failure and rejoin checks

`../../../tests/fixtures/nats-cluster/test/cluster-fixture.ts` shares the TLS cluster setup with `cluster-routes.test.ts`.
It tracks only its own children and restarts a stopped peer with the same settings
and storage directory. Startup, route checks, replica checks and process exit have
bounded waits. Provisioning waits only after the exact typed peer-offline
placement refusal; a timeout or other error fails immediately. Captured process
output stays private.

`cluster-failover.test.ts` detects the EVENTS stream leader, starts a conditional
append and kills that process. It waits for a new leader and a current surviving
replica before writing again. It checks stale-position refusal and uses the existing
lost-reply helper to check recovery of the exact saved receipt. After rejoin it
compares retained history, subject positions, the returning replica's current flag
and its local message count and sequence range. Repeating the recovered command,
including with another event id, must leave history unchanged.

[The shared history test](../../../tests/fixtures/nats/test/failover-check.test.ts) first rejects missing, repeated, reordered or moved records
and changed subject positions. The checker keeps acknowledgements and unresolved
outcomes separate, including when an unresolved event is visible in history. An
unseen timeout never becomes a claim of safe absence. The real test adds a safe
Vitest annotation containing fixture event ids, positions and the racing outcome.
These tests use one principal; duplicate-command checks are scoped to each subject.

P5-5 PR 1 provides process evidence only. Packaged node/PVC loss, placement and
rotation remain NOT RUN. Later k3d proof requires `infra/dev-stack/claim.sh` and
completed P5-4. See [the receipt](../../../docs/process/p5-5-pr1/receipt.md).

`cluster-quorum.test.ts` covers P5-5 PR 2 with the same fixture API. It records
acknowledged events, starts an append and stops the owned EVENTS leader and a
second owned peer. It cancels retries after publication starts and arranges to
drop any saved reply with the existing helper. That racing result stays unresolved.
The sole live peer receives a conditional append with a 750 ms deadline and must
return unavailable within two seconds. Its client must fail the same check for
three current stream copies that passed before the loss.

Both peers restart with their original settings and storage. The test compares
all earlier acknowledged receipts and subject positions before resolving either
uncertain request. It repeats each request with its original command identity and
expected position, checks the saved event and position, and refuses a stale write.
A further lost-reply check must save exactly one event. Each returning peer must
report the complete local message count and sequence range through its own NATS
monitor, and client reads must agree with the final history and subject positions.
The test rejects copied, unowned peer objects before stop or restart. Cleanup
targets the fixture and preserves an earlier test failure if cleanup also fails.

[The shared history test](../../../tests/fixtures/nats/test/failover-check.test.ts) isolates contiguous duplicate events and commands,
repeated acknowledgements, changed or missing acknowledgement metadata and a
missing final event. It also rejects claimed success without quorum and an
unavailable request labelled absent. An unavailable result proves no absence.
Annotations contain only fixture identities, positions, counts and statuses.
No event or API fields, access rules, adapter behaviour or account permissions
change. The exact `RISKY_FIELD_NAME` rule in `security-rules.test.ts` was checked;
the existing `commandId` field is approved and no secret values enter annotations.

This is local process evidence. Zones, Kubernetes node loss, backup survival and
packaged recovery remain NOT RUN. Packaged node/PVC proof waits for p5-4-pr4/live1.
See [the quorum-loss receipt](../../../docs/process/p5-5-pr2/receipt.md).

## Budget append evidence

`append` remains the single public write interface. Its existing statuses now include
`outcome` details: `appended`, `duplicate_saved`, `conditional_rejection_unchanged`,
`conditional_rejection_changed`, `conditional_rejection_unknown`, `transport_failure`
and `rejected`. A saved duplicate includes the validated original event and position.
Conditional results include complete later subject history where available.
`possiblyPublished` retains evidence from earlier attempts in the same operation.
An unresolved earlier publish returns unavailable even after a definite later rejection.
Failed duplicate readback is unavailable, not a proven command collision.

The field is non-enumerable so existing JSON receipts cannot expose recovery history.
It is optional for existing adapters and fault injectors. Budget callers treat
missing evidence conservatively and read saved events before accepting bare success.
No new public append method bypasses fault injection.

The implementation checks the acknowledgement stream and position and validates silo,
subject, command id and principal on duplicate readback. NATS 2.15 uses errors
10071 and 10164 for conditional refusals; neither identifies which condition failed.
See its [acknowledgement implementation](https://github.com/nats-io/nats-server/blob/v2.15.0/server/stream.go)
and [error definitions](https://github.com/nats-io/nats-server/blob/v2.15.0/server/jetstream_errors_generated.go).
`../../../tests/integration/event-store/writes/test/append-outcomes.test.ts` injects failures below the public append interface.

## Operator event-copy tests

`../../../tests/integration/event-store/recovery/test/event-backup.test.ts` exercises the collector and executable in
`infra/package/event-backup*` with disposable NATS, native restore and protocol
faults. It shares the existing connection/fixture setup and changes no permissions.
The older `../../../tests/integration/event-store/recovery/test/backup.test.ts` remains a separate command-idempotency regression.
The [operator contract](../../../infra/package/README.robot.md#event-byte-export)
records limits and the later coordinated-backup work.

The operator restore tests in `../../../tests/integration/event-store/recovery/test/event-restore.test.ts` use the package helper
with an unprovisioned target. They check source and restored event proof, refusal
without deletion, lost completion, client restart and command history after native
deduplication loss. The [package contract](../../../infra/package/README.robot.md#event-byte-restore)
describes the standalone, reachable-source limit. The adapter contract is unchanged.

The computer volume export tests use two distinct local byte streams and real
NATS archive/replay. They cover whole-set completion, independent authenticated
decryption, strict descriptors, retained homes and shared size/deadline limits.
Second-home failures must close all opened readers and leave no completed set.
The [volume export contract](../../../infra/package/README.robot.md#computer-home-export)
describes the format and the remaining live mounted-source work.
