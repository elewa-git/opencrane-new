# Memory scope and revision checks

## API

Import from `@opencrane/memory`. [access.ts](src/access.ts) exports
`scopeFor`, `resolveScope`, `scopeAccess`, `requireForgetAccess`,
`readAssistant`, `memoryAccessChecks` and the shared `MemoryRefused` class.
Import `Scope` and `MemoryOptions` from
[`@opencrane/memory/access/types`](src/access.types.ts).
A scope id must match the current silo, scope kind and owner. Matching an id
alone does not authorise a read. Pass the resolved scope and requester to
`scopeAccess`. Use `describeRights` to check removal rights. A write-only
check on assistant notes does not grant permission to read text.

## Shared readers

- [Access history](src/memory-history.ts) exposes `memoryHistory` and
  `memoryHistoryAt` through `@opencrane/memory/access-history`. Keep at most
  64 streams with a total budget of 72 MiB. Check the silo and deadline,
  copy the returned rows and include only events up to the requested
  position. Conversation streams are refused. Callers recheck permissions.
- [Revision checks](src/memory-lineage.ts) expose `memoryReferences` for
  events and `checkMemoryReferences` for projected rows through
  `@opencrane/memory/references`. Both follow supporting revisions and
  reject cycles. A failed check cannot expose the fact text.
- [Turn history](src/memory-context-fold.ts) exposes `foldMemoryContext` and
  `MemoryContextState` through `@opencrane/memory/turn-context`. Rebuild the
  facts recorded for one turn and its computer. A replay grants no new call.
- [Timings](src/memory-timing.ts) expose `measureMemoryStep` through
  `@opencrane/memory/timing`. Keep the logger name `models-memory` and event
  `memory.preparation_step`. Report the step, outcome and duration in milliseconds.

Use [Memory History](../history/README.robot.md) to read a page of facts
or check a source message. It depends on Conversations for message access.

## Signed tool requests

`memoryContextClaims` checks the fields of an already decoded payload. The Server
fixture uses it to inspect a successful request. It does not authenticate the
caller or grant access. Keep signature and request checks in `verifyMemoryContext`.

[The verifier](src/tool-context.ts) exports `verifyMemoryContext` through
`@opencrane/memory/tool-context`. The [Server handler](../../../apps/server/src/memory/mcp.ts)
passes the token, configured issuer and public keys, and the parsed request.
Use the local key set, ES256 and audience `memory-mcp`. Require both issue
and expiry times. Apply the [operation lifetime](../../events/main/src/memory-recall.ts)
and check the expiry again in milliseconds.

Compare the body digest, method or operation, scope, thread and call id before
using the returned `MemoryContext`. Models still checks the live turn and rights.
Keep the same `MemoryToolRefused` class in Server, Models and Changes so callers
recognise a refusal without reading the underlying error text.

The [contract tests](../../models/main/test/memory-context.test.ts) exercise
the Models parser and this verifier together. The [gateway tests](../../../apps/server/test/memory/mcp/README.md)
also check that a signed pass cannot be reused.

## Private tool replies

Import `MemoryToolRefusal` and the type `MemoryToolReply<Result>` from
`@opencrane/memory/tool-reply`. Use the same refusal names for writes, checks in
Models and private logs. Only the configuration refusal includes its reason in
the response from Decisions.
Return a single result in `structuredContent`. Keep the `content` array empty
so the reply contains no second copy of the private text.

## Ordering and limits

`resolveScope` has a default ten-second deadline. For a non-personal lookup it
checks the groups and computers projection checkpoints against later creation
events in this silo. Missing or stale checkpoints leave the request unavailable.
The grant reader uses the [recorded recipient kinds](../../events/grants/src/recipients.ts).
It accepts earlier revocations without a recipient kind.
`readAssistant` and each operation's grant history have a ten-second read
deadline. Keep the short access window for a write separate from history reads.

`memoryAccessChecks` shares membership and permission receipts within one
request. Never carry it across requests. When supplied with an authority check
it includes the team, assistant and relevant grant streams. Server remains
responsible for the final check and conditional append. Group and assistant
grants depend on both saved events and applied OpenFGA updates.

## Infrastructure

The caller supplies the silo, Event Store, database, membership lookup and
OpenFGA binding. An optional scope database supplies projection checkpoints.
The optional chat settings use [People's participation settings](../../people/main/src/membership/groups/options.ts).
Conversations uses the same four fields. A source check needs no chat provider settings.
No new environment variables, credentials, storage or replay steps are required.

## Operation logs

Import from `@opencrane/memory/operations`. The initial load, tools and writes
share [operations.ts](src/operations.ts) so a refusal has the same meaning
on every path. The logger name stays `server-memory`. Resolve at most eight
causes and report only a known reason or `unexpected_error`. Never pass
the error, a credential or user input to the logger. A timed operation
returns its original value or throws its original error. The
[Server guide](../../../apps/server/src/memory/README.robot.md) lists
the measured stages.

## Tests

Use the repository's [Server integration setup](../../../apps/server/README.robot.md#test-dependencies)
with PostgreSQL, NATS JetStream and OpenFGA. Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory
nice -n 10 npm run typecheck -w @opencrane/server
nice -n 10 npm run lint:reads
nice -n 10 npm test -- libs/memory/main/test/memory-history.test.ts apps/server/test/memory/recall/recall-references.test.ts
nice -n 10 npm test -- apps/server/test/memory/requests/initial-memory-refusal.test.ts
nice -n 10 npm test -- apps/server/test/identity/welcome/onboarding-memory-access.test.ts apps/server/test/memory/{facts,changes,maintenance}
```

The onboarding cases cover personal access. The Memory suite covers group
membership, assistant notes, fact changes, source visibility and access loss.
The read check counts the existing assistant and grant history calls.
