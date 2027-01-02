# Assistant evidence for a Memory write

## Request and turn

Import `AgentChangeAdmission`, `RememberAdmission` and `RememberLineageAccess`
from `@opencrane/memory-agent-evidence/admission.types`. Keep the original
deadline with each check. The caller obtains the signed claims and the
[recorded facts](../recall/README.robot.md#proof-of-the-returned-revisions)
before requesting a change.

[Evidence](src/evidence.ts) requires a saved context, a loaded conversation
and a match on requester, assistant, Computer, generation, conversation,
turn and thread. Match every reference on scope, memory id and revision.
Reject duplicates, omissions, additional facts and a different scope.

## Correct and Forget

Use `checkAgentChange` from `@opencrane/memory-agent-evidence/lineage`.
Only Correct and Forget produce a prepared change. Verify the Recall proof
including the target. A correction supplies that target separately. Reject
any revision of the target in its replacement’s dependencies. Forget must
already include the target in the loaded facts.

The supplied scope history must be present. Read the suffix from the last
sequence and reject events from another silo. Recheck the revisions when
the caller confirms the change.

## Remember

Use `confirmRememberLineage` from the same module. Confirm access, the turn
and supporting revisions without granting a new deadline. Reject a closed
conversation, an ended turn or a new context for the same turn. Recheck
the grants after reading the conversation. Both the request expiry and
the original deadline apply.

## Verification

[Test examples](test/evidence.test.ts) pin the turn, revisions and rejection
cases. [Server checks](../../../apps/server/test/memory/mcp/README.md)
exercise the tool with real permission changes.
