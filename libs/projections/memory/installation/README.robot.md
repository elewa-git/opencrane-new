# Memory installation review

## Inputs

Import `isMemoryInstallationReview` from
`@opencrane/projections-memory-installation/review`. Supply the current
`ToolPolicy`, the saved `EventEnvelope` and the review parsed with
`mcpServerReviewedDataSchema`. The caller is [Tool policy](../../tools/policy/src/tool-review.logic.ts).

## Decision

Require `isMemoryPolicyInstallation(event)` and reviewer `installation`.
The policy must have server `memory`, connection `server`, account mode `none`
and a catalogue. Compare the catalogue digest and tool counts with
`memoryRecallCatalogue()` and `personalMemoryCatalogue()`. For one complete
list the ordered tool review digests, tool names and `allow` choices must match.
Return false for a mismatch. The check cannot append an event, publish a
server, grant access to memory or enable semantic search.

## Verification

Run the [Memory policy tests](../../../../tests/integration/models/memory/test/memory-policy.test.ts)
with a local NATS fixture and the [replay cases](../../tools/register/test/startup-mcp.test.ts).
