# Memory scope checks

## API

Import from `@opencrane/memory`. [access.ts](src/access.ts) exports
`scopeFor`, `resolveScope`, `scopeAccess`, `requireForgetAccess`,
`readAssistant`, `memoryAccessChecks` and the shared `MemoryRefused` class.
[access.types.ts](src/access.types.ts) defines `Scope` and `MemoryOptions`.
A scope id must match the current silo, scope kind and owner. Matching an id
alone does not authorise a read. Pass the resolved scope and requester to
`scopeAccess`. Use `describeRights` to check removal rights. A write-only
check on assistant notes does not grant permission to read text.

## Ordering and limits

`resolveScope` has a default ten-second deadline. For a non-personal lookup it
checks the groups and computers projection checkpoints against later creation
events in this silo. Missing or stale checkpoints leave the request unavailable.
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
The optional chat settings use the four fields in Conversations'
`ParticipationOptions`. A source check needs no chat provider settings.
No new environment variables, credentials, storage or replay steps are required.

## Tests

Use the repository's [Server integration setup](../../../apps/server/README.robot.md#test-dependencies)
with PostgreSQL, NATS JetStream and OpenFGA. Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory
nice -n 10 npm run typecheck -w @opencrane/server
nice -n 10 npm run lint:reads
nice -n 10 npm test -- apps/server/test/onboarding-memory-access.test.ts apps/server/test/memory.test.ts
```

The onboarding cases cover personal access. The Memory suite covers group
membership, assistant notes, fact changes, source visibility and access loss.
The read check counts the existing assistant and grant history calls.
