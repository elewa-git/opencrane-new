# Memory scope and access checks

## API

Import from `@opencrane/memory`. [access.ts](src/access.ts) exports
`scopeFor`, `resolveScope`, `scopeAccess`, `requireForgetAccess`,
`readAssistant`, `memoryAccessChecks` and the shared `MemoryRefused` class.
Import `Scope` and `MemoryOptions` from
[`@opencrane/memory/access/types`](src/access.types.ts).
A scope id must match the current silo, scope kind and owner. Matching an id
alone does not authorise a read. Pass the resolved scope and requester to
`scopeAccess`. Choose a `ScopePurpose` from the [permissions module](src/permissions.ts).

- `Read` is the default. It checks the read grant for assistant notes.
- `DescribeRights` checks read before write for assistant notes and groups.
  Both grants are needed to forget a fact in either collection.
- `Write` checks the write grant for assistant notes without granting read access.

Each purpose still checks the requester’s identity or group membership.
A person may read, write, correct and forget facts in their own collection.

Import `readFacts` and `writeFacts` from [`@opencrane/events-grants/changes`](../../events/grants/src/changes.ts)
to check grants on a collection. Use [`permissionUnavailable`](src/permissions.ts) to
distinguish an unreachable permission service from a denied request.

## Shared readers

- [Access history](src/memory-history.ts) exposes `memoryHistory` and
  `memoryHistoryAt` through `@opencrane/memory/access-history`. Keep at most
  64 streams with a total budget of 72 MiB. Check the silo and deadline,
  copy the returned rows and include only events up to the requested
  position. Conversation streams are refused. Callers recheck permissions.
- [Operation timings](../operations/README.robot.md#timings) measure each read
  without keeping its subject or contents.

Use [recorded facts](../recorded-facts/README.robot.md) to check a revision
or replay facts already supplied to a turn.
Use [Memory History](../history/README.robot.md) to read a page of facts
or check a source message. It depends on Conversations for message access.

For tool calls, [verify the signed request](../tools/README.robot.md#signed-tool-requests)
before checking the current scope and grants.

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
For a signed tool request, pass the [trusted issuer and public keys](../tools/src/tool-context.types.ts)
as `identity`. Server supplies its process generation as `dispatchGeneration` to
refuse calls prepared for a different process.
The optional chat settings use [People's participation settings](../../people/main/src/membership/groups/options.ts).
Conversations uses the same four fields. A source check needs no chat provider settings.
No new environment variables, credentials, storage or replay steps are required.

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
