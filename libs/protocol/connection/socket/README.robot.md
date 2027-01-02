# Browser WebSocket contracts

Read [the overview](README.md) for where these checks run. The validators
use Zod in both applications. Validation alone grants no access.

## Routes and direction

- Import `clientMessageSchema` and `serverMessageSchema` from
  `@opencrane/protocol-connection-socket`. They check the two lists of
  messages in [messages.ts](src/messages.ts).
- Import `ClientMessage` and `ServerMessage` from
  `@opencrane/protocol-connection-socket/types` for static checks.
- Clients send a greeting, an event to check, or a subscription.
  [Connection checks](../checks/README.robot.md) preserve the JSON for
  [Server](../../../../apps/server/README.robot.md#members-realtime-and-shutdown)
  to check against the [event catalogue](../../../events/README.md).
- Replies can echo a greeting, report an error or an event check, or carry
  [member changes](../../people/updates/README.robot.md) and
  [chat updates](../../chat/feed/README.robot.md). A member subscription can
  resume at a saved position. Replies carry the projection generation.
- Chat permits private replies and a notice to clear one. A budget stop
  names the conversation, turn, generation and position. It cannot include
  the stored stop or the payer’s limit.

## Personal context

Import `ContextMessage`, `chatContextSubscribeSchema` and `chatContextMessageSchema` from
`@opencrane/protocol-connection-socket/context`. Both Web stores and the
Server subscription use `ContextMessage` for the topic and direction.
The strict request has
`type: "subscribe"`, `topic: "chat-context"` and optionally `budget: true`.
No member ID or assistant ID may be supplied. Server uses the authenticated
session.

The strict reply has `type: "context"`, the same topic, `data` checked by
[chatContextSchema](../../chat/context/src/context.ts) and an optional
[private budget summary](../../models/budgets/README.robot.md). Amounts
are integer euro cents. The absence of a summary remains valid.

## Verification

Run the [package tests](test/README.md) for accepted messages and malformed
fields. The [live budget tests](../../../../apps/server/test/conversations/realtime/member-budget-live.test.ts)
check that charges reach only the member entitled to see them.
