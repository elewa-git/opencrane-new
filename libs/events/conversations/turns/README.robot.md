# Assistant turn contracts

Import `turnExecutionModeSchema`, `turnSharingClassSchema` and `messageContentTypeSchema`
from [the shared fields](src/fields.ts) at `@opencrane/events-conversations-turns/fields`.

## Progress and outcomes

Import [lifecycle checks](src/lifecycle.ts) from
`@opencrane/events-conversations-turns/lifecycle`. A start requires
`conversationId`, `turnId` and `assistantId`. A thread, execution mode
and sharing class may be absent. The execution modes are `restricted`
and `memory_free`. The supported sharing class is `shared_only`.

Use [TurnStatus](src/fields.ts) from `@opencrane/events-conversations-turns/fields`
when a Computer report reaches turn admission. Only `started` opens a turn.
Both `completed` and `failed` close it, even if the start is still in flight.

An output gap, private process exit and completed turn each carry only
the conversation and turn ids. A failure adds a checked reason and
may identify `turn_completed` as the native termination.

## Messages

Import [saved messages](src/messages.ts) from
`@opencrane/events-conversations-turns/messages`. Both a streamed piece
of text and a completed message require a message id and a content type
of `text` or `markdown`. Reasoning summaries omit both fields.
All three use [the conversation text limit](../prose/README.robot.md).

## Stop requests

Import [stop requests](src/lifecycle.ts) from
`@opencrane/events-conversations-turns/lifecycle`. A member request includes
`requestedBy`. A budget request includes `reason` set to `budget` and
a non-empty `stopId`. Adding fields from the other form invalidates
both. Neither request confirms that work has stopped.
