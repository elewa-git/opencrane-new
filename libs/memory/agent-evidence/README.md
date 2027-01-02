# Facts behind an assistant’s change

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Facts behind an assistant’s change

**Changing a remembered fact**

Assistant receives facts for a turn → **Check the turn and cited facts** → Save or refuse the change

## What this is

A person may edit a saved preference while their assistant is still preparing a reply.
Before the assistant changes that preference, these checks confirm which version it saw and
whether it may still use it. A stale or borrowed reference stops the change.

## Where it fits

[Server](../../../apps/server/src/memory/README.md) receives a private
Memory request through the Agent Gateway. It verifies the signed request
and gives this package the original turn and access checks. The
[write commands](../changes/README.md) decide whether to save the change.

```mermaid
flowchart LR
  server["apps/server<br/>private Memory request"] -.-> evidence["libs/memory/agent-evidence<br/>turn and fact checks"]
  changes["libs/memory/changes<br/>assistant save"] -.-> evidence
  evidence -.-> recall["libs/memory/recall<br/>proof of returned facts"]
  evidence -.-> revisions["libs/memory/recorded-facts<br/>current revisions"]
  evidence -.-> events["libs/events<br/>conversation events"]
  evidence -.-> store["libs/event-store<br/>later events"]
  evidence -.-> rights["libs/models<br/>types for access checks"]
```

This package runs in the caller’s process. It reads later events from
NATS JetStream through the supplied store and never writes a fact or opens
a connection of its own.

### Business logic

```mermaid
flowchart TD
  decision{"Has the turn ended?"} -->|Yes| yesPath["Refuse the change"]
  decision -->|No| noPath["Continue the other checks"]
```

- Every required revision must appear exactly once with the right scope, and a replacement
  cannot cite its own target as evidence.
- The request is refused if the turn has ended or a supporting fact has changed, and later
  permission changes are checked too.
- After any wait, the caller repeats the checks within the original deadline before saving.

## What it is responsible for

- Match the person, assistant, Computer, conversation and turn to the saved request.
- Confirm that the assistant supplied every required revision exactly once.
  Check the scope as well as the fact id and revision.
- Check later events and permission changes within the original deadline.
  Refuse a request if the turn ended or a supporting fact changed.

## Processes it handles

**An assistant corrects a preference.** The check includes the saved target
alongside the other facts the assistant used. The replacement cannot refer
back to the target as its own evidence.

**A turn ends while a save waits.** The caller runs the check again after
the wait. It sees the later event and refuses to proceed on behalf of the
closed turn.

## How to run or test it

Run from the repository root. These tests use examples of signed request
fields and saved facts without starting a service.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-agent-evidence
nice -n 10 npx vitest run libs/memory/agent-evidence/test
```

Exercise the same checks with a real conversation and permission changes
using the [Server setup](../../../apps/server/README.md#how-to-run-or-test-it).

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/remember/lineage.test.ts
```

Once Server verifies the request, it can prepare a correction or deletion.
The command must still run the returned checks before committing.

```ts
import { checkAgentChange } from '@opencrane/memory-agent-evidence/lineage';

export async function verifyPreparedChange(request: Parameters<typeof checkAgentChange>)
{
  const prepared = await checkAgentChange(...request);
  if (prepared)
    await prepared.confirm();
}
```

## Where to read more

- [Memory](../README.md) explains access, changes and private delivery.
- [Turn checks](README.robot.md) describe proof, revisions and expiry.
- [Implementation](src/README.md) and [tests](test/README.md) cover each decision.
