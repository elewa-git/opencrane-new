# Chat Feed and Live Update Contracts

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Chat Message Contracts](../README.md) › Chat Feed and Live Update Contracts

Load or subscribe to a chat → **Check its rows and updates** → Show the conversation

## What this is

A person reading a chat needs saved history and live updates to agree. A malformed row could show the wrong tool result or describe a chat with the wrong members.

This package gives the server, web app, conversations code and socket protocol one shared set of checks. For example, the web app can pass a feed reply to `chatFeedSchema` and get back typed rows, the current position and the state of the assistant's computer.

## Where it fits

```mermaid
flowchart LR
  server["Server"] -->|"feed replies and live updates"| web["Web app"]
  web -->|"subscribe requests"| server
  server -.-> feed["protocol-chat-feed"]
  web -.-> feed
  conversations["Conversations"] -.-> feed
  socket["protocol-connection-socket"] -.-> feed
  feed -.-> zod["zod"]
  feed -.-> json["protocol-json"]
  feed -.-> convo["events-conversations"]
  feed -.-> activity["events-conversations-activity"]
  feed -.-> children["events-conversations-children"]
  feed -.-> membership["events-conversations-membership"]
  feed -.-> reports["events-conversations-reports"]
  feed -.-> decisions["events-decisions"]
  feed -.-> tools["events-tools-calls"]
```

Dotted arrows are imports. Solid arrows are data sent at runtime.

### Business logic

Every row has an identifier, position, type, time and data. Some types then have extra rules, set by the event that owns the fields.

```mermaid
flowchart TD
  row["Row received"] --> base{"Common fields valid?"}
  base -->|"No"| reject["Reject the row"]
  base -->|"Yes"| type{"Which type?"}
  type -->|"Conversation created"| mode["Check members and assistant against the chat mode"]
  type -->|"Command, tool, decision or consent refusal"| fields["Check the fields for that type"]
  type -->|"Any other type"| accept["Accept the row"]
  mode --> valid{"Valid?"}
  fields --> valid
  valid -->|"Yes"| accept
  valid -->|"No"| reject
```

A budget stop update must name the turn it stopped. It cannot carry a row or computer status.

## What it is responsible for

- The shape of saved chat rows and pages of chat history
- The shape of live updates, budget stops and private replies
- The shape of a request to subscribe to a conversation
- The allowed computer states, which are `ready`, `starting`, `recovering` and `not_applicable`

Callers handle access, storage, delivery and the order in which updates are applied.

## Processes it handles

1. **Loading history** checks each row and the position, generation and computer state that come with the page.
2. **Following a chat** checks the subscribe request and each update that follows. The shared update names help a caller decide when to reload or clear a chat.
3. **Showing a private reply** checks the reply text and its turn, thread and generation. A separate message reports that private output was cleared.

## How to run or test it

This package is a library. Callers import its checks from `@opencrane/protocol-chat-feed` and its types from `@opencrane/protocol-chat-feed/types`.

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/feed
nice -n 10 npx vitest run libs/protocol/chat/feed
```

## Where to read more

- [Technical guide](README.robot.md)
- [Source guide](src/README.md)
- [Test guide](test/README.md)
