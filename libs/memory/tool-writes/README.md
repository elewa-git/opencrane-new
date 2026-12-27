# Saving a fact for an assistant

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Saving a fact for an assistant

**Remembering a preference during a private chat**

Assistant learns a preference → **Save it with permission** → Assistant receives a receipt

## What this is

Someone tells their private assistant that they prefer morning meetings, and the assistant
wants to keep that for later. This step saves the fact and returns a receipt while the turn
is still authorised. Access can end during a save, so permission is checked again before
anything is returned.

## Where it fits

Server passes in the signed request with its original permission checks, then hands the
receipt back to the assistant.

[Server](../../../apps/server/src/memory/README.md) receives the signed
request through the Agent Gateway. It supplies the original permission
checks and the facts shown to the assistant. This library uses the same
[Memory commands](../changes/README.md) as a member's own save.

```mermaid
flowchart LR
  server["apps/server<br/>private tool requests"] -.-> tool["libs/memory/tool-writes<br/>assistant saves and receipts"]
  tool -.-> recall["libs/memory/recall<br/>proof of returned facts"]
  tool -.-> evidence["libs/memory/agent-evidence<br/>turn and fact checks"]
  tool -.-> commands["libs/memory/changes<br/>save the fact"]
  tool -.-> main["libs/memory/main<br/>turn, scope and timings"]
  commands -->|conditional append| events["NATS JetStream<br/>scope events"]
```

This package runs inside Server. It opens no listener and stores no facts
of its own. The command handler records the change in the scope’s event stream.

### Business logic

```mermaid
flowchart TD
  decision{"Is the turn still authorised?"} -->|Yes| yesPath["Return the receipt"]
  decision -->|No| noPath["Withhold the reply"]
```

- The assistant must prove which input it was originally given, and chat message sources
  that it supplies itself are refused.
- The turn, its grants and the supporting revisions are rechecked against the original
  deadline.
- If the turn closes during the save, the reply is withheld even though the fact may already
  be stored.
- An unconfirmed result stays distinguishable from a saved fact, and receipts leave out
  private text.

## What it is responsible for

- Check that the assistant supplied the proof for its original input.
  Refuse chat message sources supplied by the assistant.
- Recheck the turn, grants and supporting revisions using the original
  deadline and private keys.
- Return the command receipt without private text. Keep an unconfirmed
  result distinguishable from a saved fact.

## Processes it handles

**An assistant remembers a preference.** The request supplies the facts
that support the new statement. The handler checks them against the
original turn and asks the normal save command to record it.

**A turn closes during the save.** The handler confirms the original
permission again before releasing the receipt. If the turn ended, it
withholds the reply. The event store still determines whether the command
succeeded.

## How to run or test it

Run the type check and use the [Server test setup](../../../apps/server/README.md#how-to-run-or-test-it)
for the private tool checks.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-tool-writes
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/remember
```

The caller can forward a verified request using the handler’s parameter types.

```ts
import { rememberToolResult } from '@opencrane/memory-tool-writes/remember';

export async function saveForTurn(request: Parameters<typeof rememberToolResult>)
{
  const reply = await rememberToolResult(...request);
  return reply.structuredContent;
}
```

## Where to read more

- [Memory](../README.md) explains how a member grants access to a scope.
- [Tool contracts](README.robot.md) identify the inputs, checks and possible receipts.
- [Implementation](src/README.md) links each step to its owner.
