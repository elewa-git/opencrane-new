# Side conversation requests

## What this is

Check the review, start, status and retry messages for a side conversation.
A member can ask a team assistant about an earlier group message. Before
starting a separate chat, the member checks who will join it, which group
pays and how much the assistant may spend.

## Where it fits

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
  commands -->|record one change| log["Event log"]
```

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

See the [HTTP API](../../../../docs/api/group-chats.md#reviewed-child-requests),
[message details](README.robot.md), [source guide](src/README.md), [domain map](../../../../docs/architecture/areas.md) and
[test examples](test/README.md).
