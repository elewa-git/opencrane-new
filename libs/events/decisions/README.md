# Permission and tool dispatch records

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Permission and tool dispatch records

**Separating permission from tool dispatch**

Read the event name → **Check the matching fields** → Show the decision outcome

## What this is

A chat reader needs to know what each saved record proves. One shows that a tool call was
allowed, and another shows that its permit was used to start a request. Neither proves that
the request was sent, arrived or ran.

## Where it fits

Within [Events](../README.md), the [registry](../main/README.md) uses the
definitions to register a decision and the start of a tool call.
[Protocol](../../protocol/chat/feed/src/feed.ts) uses the decision check for the chat feed.
The [Approver](../../../apps/approver/README.md) decides whether to permit a request.
Only the [Agent Gateway](../../../apps/agent-gateway/README.md) can send an agent's
call to a tool. These checks run in memory without contacting either service.

```mermaid
flowchart LR
  registry["Event registry"] -.-> records["Decision records"]
  chat["Chat feed"] -.-> records
  approvals["Approval reader"] -.-> records
  records -.-> names["Decision names and outcomes"]
  records -.-> calls["Tool call checks"]
  records -.-> credentials["Credential release checks"]
  records -.-> fields["Event fields and definitions"]
```

### Business logic

- Event names, routes and outcomes stay stable for existing silos, and a pending decision
  stays distinct from an approval.
- A consumed approval identifies the request that used it but cannot prove that a tool
  replied.

## What it is responsible for

Keep the event names, routes and outcomes used by existing silos stable.
A pending decision must stay distinct from an approval. The [gateway](../../../apps/agent-gateway/README.md)
carries requests. A saved record describes a past action and grants no new permission.

## Processes it handles

A chat reader checks the event name before selecting the right fields. The
[decision record](src/decision-recorded.ts) includes the outcome.
A consumed approval identifies the request that used it. It cannot prove a tool replied.
The [event definitions](src/decision-events.ts) also check how many local tools a
subscription response requested and the digest of those calls.
The [dispatch record](../main/src/registry.ts) describes what happened to the call.

## How to run or test it

Run these commands at the repository root. They need no running services.

```sh
nice -n 10 npm run typecheck -w libs/events/decisions
nice -n 10 npx vitest run libs/events/decisions/test
nice -n 10 npm run check:events
```

Use the name to identify a decision among rows in a chat feed.

```ts
import { DecisionEventType } from '@opencrane/events-decisions';

function isDecision(rowType: string)
{
  return rowType === DecisionEventType.Recorded;
}
```

## Where to read more

See the [saved names](src/README.md), [compatibility tests](test/README.md)
and [exact contract](README.robot.md).
