# Memory write permissions

## Source checks

Import `checkSources` from `@opencrane/memory-change-access/sources`.
The [save command](../changes/src/commands.ts) supplies the original
requester, scope, sources and command id. For a member statement both
`memberId` and `commandId` must match. A message requires the
[personal scope](../../protocol/memory/reads/src/read-values.ts) defined by the Memory protocol.
[History](../history/src/message-source.ts) checks the message and the
requester’s current rights. Convert a denied chat read to `MemoryRefused`
and propagate an unrelated read failure.

## Corrections and deletions

Use `confirmChange` from `@opencrane/memory-change-access/change-authority`.
Import `AgentChange` and `WriteAuthority` from
`@opencrane/memory-change-access/change-authority.types`. The
[correction](../changes/src/correct.ts) and [deletion](../changes/src/forget.ts)
commands supply the original requester, the fresh check and its deadline.

For a human request, run the supplied check. For an assistant, first confirm
membership, then run the fresh check and verify the turn and supporting
facts. Propagate a recognised refusal immediately. After any other failure,
check membership again within the original deadline. A confirmed removal
takes precedence. If membership still holds, propagate the original error.

## Verification

[Refusals](test/change-authority.test.ts) distinguish membership, Memory
and permission failures from an unavailable dependency. The
[Server change tests](../../../apps/server/test/memory/changes/README.md)
use the real command path and event store. Keep exact search in
[History](../history/README.md). These checks do not enable semantic Recall.
