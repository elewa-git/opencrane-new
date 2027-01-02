# Desktop viewing record contracts

## Open and stop

Import `computerViewDataSchema`, `computerViewStoppedDataSchema`
and `ViewStop` from `@opencrane/events-computers-viewing/views`.
A session requires `sessionId`, `conversationId`, `computerId`, `assistantId`,
`memberId`, a positive integer `generation` and a zoned `expiresAt`.
A stop repeats these fields and adds a reason from `ViewStop`.

## Refused attempts

Use `computerViewRefusedDataSchema` and `ViewRefusal` from the same module.
A refusal identifies the attempt by `attemptId` and can omit the conversation.
It cannot include session details.

## Callers

Import the types `ViewStopReason` and `ViewRefusalReason` from
`@opencrane/events-computers-viewing/views.types`. Both sets of reasons
include `unavailable`. The [registry checks](../../../../tests/events/contracts/test/registry.test.ts)
pin their independent wire values and the schemas used for replay.
