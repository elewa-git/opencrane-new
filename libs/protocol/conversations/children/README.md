# Side conversation requests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Conversation messages](../README.md) › Side conversation requests

**Asking an assistant about a group message**

Choose a group message → **Review people and cost** → Start a side conversation

## What this is

A member may want a team assistant's help with an earlier group message in a separate chat.
Before it starts, they need to see who will join, which group pays and how much the
assistant may spend. These messages carry that review, the start request and any later
status or retry.

## Where it fits

Web uses them to show the review, while Server checks the session and Conversations checks
current access before saving the choices.

These [conversation messages](../README.md) run in memory in the
[Web review store](../../../../apps/web/state/conversations/direct/review/README.md),
[Server](../../../../apps/server/src/chat/children/README.md) and
[Conversations](../../../conversations/main/src/turns/children/README.md).
The command checks current access and saves the agreed choices.
[Conversation events](../../../events/conversations/children/README.md)
supply the allowance and failure checks that also apply during replay.

```mermaid
flowchart LR
  web["Web<br/>review and confirm"] -->|review or start| server["Server<br/>check session"]
  web -.-> messages["Protocol<br/>side conversation messages"]
  server -.-> messages
  server -->|submit choices| commands["Conversations<br/>check access"]
  commands -.-> messages
  messages -.-> fields["Conversation events<br/>allowance and failures"]
  messages -.-> groups["Conversation membership<br/>audience limits"]
  messages -.-> ids["Conversation events<br/>conversation IDs"]
  commands -->|record one change| log["Event log"]
```

### Business logic

- A review request covers the source message, assistant, audience and allowance.
- The reply must include the selected payer, a signed review and an expiry.
- If a start reply is lost, Web can ask for the request's status.
- A request the member cannot see returns no identifiers.
- A retry supplies a new retry ID and the original failure reference, leaving the reviewed
  choices unchanged.

## What it is responsible for

- Check the source, assistant, audience and allowance in a review request.
- Require the selected payer, signed review and expiry in the reply.
- Keep a hidden request distinct from a confirmed start or a saved failure.
- Limit retry input to a new retry ID and the original failure reference.

## Processes it handles

A start reply is lost. Web can ask for the request status. If the member
cannot see a matching request, the reply gives no identifiers. A visible
failure may be retried by reference, without replacing the reviewed choices.

## How to run or test it

Read the status before deciding what Web may show.

```ts
import { childRequestStatusSchema } from '@opencrane/protocol-conversations-children';

const status = childRequestStatusSchema.parse({ state: 'unknown' });
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-conversations-children
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/children/test
```

## Where to read more

[origin.ts](src/origin.ts) exports `chatOriginSchema` from
`@opencrane/protocol-conversations-children/origin`. It names the original
message only when the requester can see the parent.

See the [HTTP API](../../../../docs/api/group-chats.md#reviewed-child-requests),
[message details](README.robot.md), [source guide](src/README.md), [domain map](../../../../docs/architecture/areas.md) and
[test examples](test/README.md).
