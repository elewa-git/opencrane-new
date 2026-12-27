# Browser WebSocket messages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Connection messages](../README.md) › Browser WebSocket messages

**Keeping a member's screen current**

Open the budget card → **Request assistant updates** → Show the latest amounts

## What this is

A member may have chat activity, membership changes and budget details arriving in the same
browser. One connection carries them all, so both ends must agree on what each side can
send. For example, opening the budget card asks for assistant updates with the budget
included.

## Where it fits

Server uses these checks to read requests, and Web checks each reply before updating the
rest of the app.

The [Web connection store](../../../../apps/web/state/connection/README.md)
checks replies before it tells the rest of the app. [Server](../../../../apps/server/src/realtime/README.md)
checks the session and each subscription. The validators run in memory in
both applications. They do not open sockets or read the event log.

```mermaid
flowchart LR
  web["Web<br/>connection store"] -->|subscribe| server["Server<br/>session and access"]
  server -->|send updates| web
  web -.-> socket["Socket messages<br/>requests and replies"]
  server -.-> socket
  socket -.-> checks["Connection checks<br/>greetings and events"]
  socket -.-> chat["Chat<br/>activity and private replies"]
  socket -.-> members["People<br/>membership changes"]
  socket -.-> budget["Budgets<br/>member totals"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the member ask for the budget?"} -->|Yes| yesPath["Request assistant updates and a budget summary"]
  decision -->|No| noPath["Request assistant updates only"]
```

- Requests from Web and replies from Server have separate lists of allowed messages.
- Server checks the session and each subscription, then decides what the member may see.
- A budget summary may be included when the member asks for it.
- The message checks do not open connections or read the event log.

## What it is responsible for

- Check which requests Web can send and which replies Server can send.
- Check requests for updates about the signed-in member’s assistant.
- Allow a budget summary in the reply when the member asks to see it.

## Processes it handles

A member opens their budget card. Web asks for updates about their assistant
and includes a request for the budget. Server decides what that member may
see. Web checks each reply before updating the displayed amounts. An older
reply that omits the budget is still valid.

## How to run or test it

Read a greeting using the request validator.

```ts
import { clientMessageSchema } from '@opencrane/protocol-connection-socket';

const greeting = clientMessageSchema.parse({ type: 'hello', text: 'Hello' });
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-connection-socket
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/connection/socket/test
```

## Where to read more

See the [message details](README.robot.md), [source files](src/README.md),
[wire examples](test/README.md) and [other connection checks](../README.md).
