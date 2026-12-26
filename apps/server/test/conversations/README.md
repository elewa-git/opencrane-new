# Conversation tests

Check what Server saves when a person sends a message, who can read it
and what reaches an assistant.

## What it is responsible for

Follow requests from the original conversation through the saved events
and the reply that another participant receives.

## Main files

- [Computer bridge lifetime](bridge/README.md)
- [Live updates](realtime/README.md)
- [Direct and group conversations](direct/README.md) cover membership, messages and private lists.

[Wire examples](examples.ts) keep saved values and assertions independent of the service code.

[Side conversations](children/README.md) exercise a request to continue a
message in a separate chat, from choosing participants to sharing an answer.

[Sending messages](messages/README.md) checks new chat requests and the text that can be saved.

[Access](access/README.md) checks what members may read and what their assistants receive.

[Display](display/README.md) checks which chat details and Computer state a caller sees.

[Saved history](summary/README.md) covers the facts needed for another turn and the
memory used to keep those facts available.

[Turns](turns/README.md) cover starting work, tool access and failure reports.

[Shared assistant access](shared/README.md) covers group permissions, session
isolation and the reports that a requester can read.

## How it connects

[Server chat handlers](../../src/chat/README.md) apply the
[conversation rules](../../../../libs/conversations/main/README.md).
The tests control what has already been saved when a request arrives.

## How to run or test it

With the [Server test services](../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/`.
