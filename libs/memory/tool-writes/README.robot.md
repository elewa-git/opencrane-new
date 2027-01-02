# Private Memory write contracts

## Remember

Import `rememberToolResult` from `@opencrane/memory-tool-writes/remember`.
[Server](../../../apps/server/src/memory/mcp.ts) verifies the request and
supplies the original turn, rights, input, deadline and private key checks.
Reject a non-empty list of sources. Verify the Recall proof for the
prepared input generation. Keep the request id and original deadline when
calling [remember](../changes/src/commands.ts).

Use [agent evidence](../agent-evidence/README.robot.md) to confirm the
original turn. Confirm access to loaded facts when present. Check the
private keys before and after this work. After saving, run the checks
again before returning a receipt.

## Replies

Import `RememberReply` and `ChangeReceipt` from
`@opencrane/memory-tool-writes/tool-receipts.types`. The Remember response
contains an empty content list and the returned receipt in
`structuredContent`. A correction or deletion uses the corresponding
command’s return type. Preserve unconfirmed results.

## Verification

[Remember cases](../../../apps/server/test/memory/mcp/remember/README.md)
check the grant, proofs and revisions across a write. [Delivery tests](../../../apps/server/test/memory/tools/remember-backend-delivery.test.ts)
also check a stopped turn and withheld receipts.
