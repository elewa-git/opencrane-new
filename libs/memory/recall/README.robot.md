# Recall references and proofs

## Reading a saved turn

Use `readRecordedContext` from [Events](../../events/memory/context/README.robot.md#saved-memory-turns).
The revision watcher, the Server bridge and the Stop check use the event
validator for the whole record, including its source and conversation.
Return the validator’s result, including defaults. Malformed JSON or an
invalid event fails the read before a caller can act on it.

## Saving reports

Use `mustRefuseMemoryReport` from `@opencrane/memory-recall/reports` before
hashing content, saving text or publishing files. A turn without recorded
Memory follows the ordinary checks. With Memory, only a personal session
may save content. Use the saved conversation, assistant kind and message
settings. A report cannot choose its own privacy rules.

[Server](../../../apps/server/src/chat/reports/reports.ts) still validates reports,
publishes files and records lost output without the text. Check [refusals](../../../apps/server/test/memory/reports/memory-report-boundaries.test.ts)
and [replay](../../../apps/server/test/memory/reports/memory-reports.test.ts) together.

## Withdrawing loaded facts

Import `invalidateMemoryContext` or `invalidateMemoryAccess` from
`@opencrane/memory-recall/withdrawal`. Both match the conversation, turn,
thread and input generation to the recorded load. A correction or deletion
needs the saved event id. Omit it for expiry. The access check rejects an
event id. Read the conversation and permission receipts before starting
the short access check. Treat permission lag as unavailable.

Recover an existing receipt before checking for another cause. Append
`agent.memory_context_recorded` once at the checked conversation position.
A conflict or concurrent closure requires a fresh read. Import `confirmedBinding` and `identityFields` from
`@opencrane/memory-recall/stop`. Require the saved event on the original
private conversation and check its requester and assistant. Server matches
the live connection to the saved turn and sends Stop. See the [withdrawal tests](../../../apps/server/test/memory/requests/memory-invalidation.test.ts)
and the [access checks](../../../apps/server/test/memory/delivery/access/README.md).

## Initial access and preview

Import `initialMemoryAccess` from `@opencrane/memory-recall/initial-access`.
Confirm saved membership before using OpenFGA, the permission service. Check
that membership events have been applied. Reuse permission results only within
this load. At confirmation check membership positions first. A change to the
Memory catalogue needs a verified renewal. Keep the original deadline.

Import `turnMemoryPreview` from `@opencrane/memory-recall/preview`. Read the
chat creation event and check the requester, posting rights, running turn and
computer generation. Pass the thread to `memoryReadPermission` for discovery.
Add the scope for each Recall check. Both use the saved policy locally, without
sending a tool request. Select permitted preferences and pinned facts from one
projection generation. Read supporting history before the final
access checks. Limit the preview to 32 references and 16 KiB. Recheck keys
after the last asynchronous access check.

## Initial delivery

Call `prepareInitialMemory` from `@opencrane/memory-recall/initial-delivery`
with the Memory options and the turn identity. Reject any caller-supplied
evidence of readiness. [Isolation](../../isolation/main/README.md) checks
the private key directory and files. Keep the same directory identity
through preparation, loading and release.

Save `agent.memory_context_recorded` on the conversation stream first
with action `prepared`, then with `loaded` when Server calls `load()`.
Keep the text in the live request only. A load does not dispatch the turn.
Before `consume()` hands the block to Server, check current grants, the
recorded turn and the selected revisions. Clear the text before calling
the consumer. A lost reply cannot cause a second handover.

## Preparing a tool request

[Server](../../../apps/server/src/memory/mcp.ts) creates one `memoryPreparations`
instance from `@opencrane/memory-recall/preparation`. Reserve one of 128 places
before loading history. Limit the read to ten seconds. Discard unused entries
after 30 seconds. A restart loses these entries.

Remember, Correct and Forget can prepare their scope history. Recall also
checks access before reading any fact text. Reserve room for the envelope
and proof within the 16 KiB reply. A signed request consumes its entry before
checking the expiry, the original turn, tool call, body digest and input
generation. Server checks current rights again before it acts.

## Page preparation

Call `recallReferences` from `@opencrane/memory-recall` with the same scope,
snapshot and deadline used by [preparation](src/preparation.ts).
The caller provides its database connection, stream reader and key directory.
The function checks the derived scope id against the silo, kind and owner.

Read metadata for up to 64 fact ids and fetch at most 256 dependency links
per query, in primary key order. Include links from older revisions. Check
the saved number of links before following them. An incomplete batch, a wrong
owner or a position beyond the snapshot invalidates preparation. Check both
the position and generation again after the last read.

[Models](../../models/main/README.md) checks references against the loaded
facts and the current keys. A revision cannot stand in for another revision
of the same fact. No supporting text or ciphertext is fetched by these queries.

## Recording delivery

Import `readRecallContext` and `recordRecall` from
`@opencrane/memory-recall/delivery`. The first read uses
[Conversations](../../conversations/main/README.md) to load the turn before
the short access check. In isolated mode a later read cannot restart from
the first event. Refuse a closed conversation, an ended turn or a competing
Memory load.

Before each append, check the page position and generation, the conversation,
the original rights, the deadline and all returned revisions. A new input first
records preparation. The loaded record carries revision ids, the scope position,
the reply size and whether anything was omitted. Each record uses a conditional
append to the conversation stream. Confirm again before returning the page.
If the turn closed during the append, keep the record and refuse delivery.

## Proof of the returned revisions

Use `@opencrane/memory-recall/proof` for `recallProofBytes`, `recallProof` and
`checkRecallProof`. Reserve space for the proof before filling the page.
Only facts without a refusal reason contribute an id and revision.

The signature covers the encoded binding and up to 20 revision pairs.
The binding includes the silo, requester, assistant, computer and generation,
conversation, turn, thread, content access, scopes and input generation.
Check the signature before decoding the payload. Refuse more than 7,500
decoded bytes before parsing JSON. Keep the existing signing key in Server.

A supplied target must occur in the proof. Require every returned revision
among the dependencies, all in the selected scope. An empty dependency list
is allowed only for Remember with an empty proof of returned revisions.
[Agent evidence](../agent-evidence/src/evidence.ts) also checks the
facts supplied when the turn began. The proof alone never grants access.

## Tests

The [reference tests](../../../apps/server/test/memory/recall/recall-references.test.ts)
compare the result with saved history. The
[proof tests](../../../apps/server/test/memory/recall/memory-recall-proof.test.ts)
check the binding, payload and references. The
[private tool tests](../../../apps/server/test/memory/mcp/README.md) exercise
the callers and their permission checks.
