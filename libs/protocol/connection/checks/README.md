# WebSocket checks

## What this is

Check WebSocket greetings, error replies and requests to validate an event.
For example, a client can send a greeting and check that it receives the
same text and a timestamp through a development proxy.

## Where it fits

[Server](../../../../apps/server/src/realtime/websocket.ts) checks the session and
handles the connection. The [message list](../../connection/socket/src/messages.ts)
uses these checks alongside [member updates](../../people/updates/README.md)
and chat messages. This [connection](../README.md) package can check a
message without opening a socket, reading a session or saving an event.

```mermaid
flowchart LR
  client["Client<br/>WebSocket"] -->|sends a greeting or event| server["Server<br/>connection handler"]
  server -->|returns the result| client
  server -.-> checks["Connection<br/>request and reply checks"]
  protocol["Protocol<br/>all socket messages"] -.-> checks
  checks -.-> json["JSON<br/>preserve event fields"]
  server -.-> events["Events<br/>catalogue checks"]
```

## What it is responsible for

- Require a greeting with text and a reply that includes a timestamp.
- Check that an error includes a message the client can read.
- Keep the original JSON event so the catalogue can check every field.
- Require the result to say whether the event passed.

## Processes it handles

A client may ask whether an event matches its definition.
[Server](../../../../apps/server/README.robot.md) checks the request,
then gives the original event to the [catalogue](../../../events/README.md).
A successful reply means that the event passed validation. The socket
does not append it to the event log.

## How to run or test it

Run these commands at the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-connection-checks
nice -n 10 npx vitest run libs/protocol/connection/checks/test
```

Check a greeting before sending it down the socket.

```ts
import { helloMessageSchema } from '@opencrane/protocol-connection-checks';

const greeting = helloMessageSchema.parse({ type: 'hello', text: 'Hello' });
```

## Where to read more

- [Message fields](README.robot.md) gives the accepted request and reply shapes.
- [Source](src/README.md) shows how clients get the checked types.
- [Server tests](../../../../apps/server/test/process/startup/server.test.ts) exercise the socket.
