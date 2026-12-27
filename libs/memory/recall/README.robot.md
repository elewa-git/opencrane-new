# Recall references and proofs

## Preparing a tool request

[Server](../../../apps/server/src/memory/mcp.ts) creates one `memoryPreparations`
instance from `@opencrane/memory-recall/preparation`. Reserve one of 128 places
before loading history. Limit the read to ten seconds. Discard unused entries
after 30 seconds. A restart loses these entries.

Remember, Correct and Forget can prepare their scope history. Recall also
checks access before reading any fact text. Reserve room for the envelope
and proof within the 16 KiB reply. A signed request consumes its entry before
checking the expiry, the original turn, tool call, body digest and input
generation. Copy the authorised scopes at preparation time and compare their
values in order. A caller cannot replace a scope through a later change to its
own array. Server checks current rights again before it acts.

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

Use `RecallDelivery` from `@opencrane/memory-recall/types` for one page and
its matching rights, snapshot, reply size, conversation and revision checks.
Keep the page text in memory. The receipt needs revision ids only.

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

Pass `RecallClaim` from `@opencrane/memory-recall/types` to `checkRecallProof`
with the input generation confirmed by Server. A supplied target must occur
in the proof. Require every returned revision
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
