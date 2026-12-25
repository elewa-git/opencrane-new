# Computer messages

## What this is

Identify the kind of message Server receives from a Computer without changing
the message.
A frame is a single message on the connection. Its type tells
Server which checks to run next. This package also names the Stop message
Server sends when a spending limit or a closed chat prevents further work.

## Where it fits

The [Server bridge](../../../apps/server/src/chat/bridge.ts) uses the
[private output reader](../../../apps/server/src/chat/live/private-output.ts) to decode
each message. This part of [Conversations](../README.md) checks for a
string `type` and returns the same object, including unexpected fields.
The private reply handler can then reject a reply containing a field
it does not allow.

The check runs in Server and needs no network connection or database.

```mermaid
flowchart LR
  computer["Computer"] -->|message| server["Server bridge"]
  server -.-> frame["Conversations · Frames"]
  frame -.-> zod["Zod"]
  server -.-> reply["Private reply checks"]
  server -.-> report["Report checks"]
```

## What it is responsible for

- Reject a missing or non-string type, a list or a value that is not an object.
- Keep the original fields for the next check, even for a new message type.
- Leave access, validation of the message body and storage to the receiver.

## Processes it handles

When a private reply arrives, Server reads its type before selecting the
reply handler. That handler still needs to check the full message and match
the reply to an admitted turn.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations-frames
nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/frames/test/
```

Inspect the message type before selecting the operation.

```ts
import { computerFrameSchema } from '@opencrane/conversations-frames';

const received = { type: 'private_reply', text: 'Your answer' };
const frame = computerFrameSchema.parse(received);
```

## Where to read more

Read the [validator](src/README.md), [examples](test/README.md) and
[exact checks](README.robot.md). See [Server](../../../apps/server/README.md)
for how it handles a connection.
