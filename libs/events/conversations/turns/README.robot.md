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

[Server cleanup](../../../../apps/server/src/chat/commands/close-cleanup.ts) uses
`TurnStopReason.ConversationClosed` for a queued failure and the stop sent to a running
turn. The Computer closes the matching private process on this stop. An ordinary
interruption keeps its normal completion order.

## Messages

Import [saved messages](src/messages.ts) from
`@opencrane/events-conversations-turns/messages`. Import [MessagePostedData](src/messages.types.ts)
as a type from `@opencrane/events-conversations-turns/messages.types`.

Posts identify a conversation and an author. The [principal check](../../envelope/src/envelope.ts)
allows a human, an agent or a system. It only checks the kind of author.
It does not grant access to the conversation. Each post has an utterance and a content type of `text` or
`markdown`. A post can carry up to 100 [file ids](../../fields/src/ids.ts),
a `memory_free` execution mode and a ChatGPT plan reference as a digest.
It needs no turn id. `maximumMessageAttachments` applies both here and in the
[message command](../../../conversations/commands/src/request.ts).
A saved post can include an empty list. A request must omit the list or
include at least one file. Server checks whether the member may post.

Both a streamed piece of text and a completed message require a message id
and a content type
of `text` or `markdown`. Reasoning summaries omit both fields.
Posts and all three records use [the conversation text limit](../prose/README.robot.md).

## Stop requests

Import [stop requests](src/lifecycle.ts) from
`@opencrane/events-conversations-turns/lifecycle`. A member request includes
`requestedBy`. A budget request includes `reason` set to `budget` and
a non-empty `stopId`. Adding fields from the other form invalidates
both. Neither request confirms that work has stopped.
