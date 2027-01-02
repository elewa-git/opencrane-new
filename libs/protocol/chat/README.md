# Chat Message Contracts

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Protocol](../README.md) › Chat Message Contracts

Open a chat → **Check what is sent and received** → Show the conversation

These five packages define the data that OpenCrane services and the web app exchange about a chat. Each one holds Zod schemas and types for one part of the chat, so a caller imports only the part it needs. A reply that does not match its schema is caught before anyone sees it on screen.

## Packages

| Package | What a caller gets |
| --- | --- |
| [feed](feed/README.md) | Checks for conversation rows, live updates, private replies and subscribe requests |
| [directory](directory/README.md) | Checks for the chat list, the Welcome row and the list changed reply, plus a short title made from message text |
| [participants](participants/README.md) | Checks for colleagues, groups, chat participants and requests to add, remove or leave |
| [changes](changes/README.md) | Checks for the receipt of a saved change and the reasons a message was refused |
| [context](context/README.md) | Checks for the member, assistant, plan offers and memory status that surround a chat |

## Who uses them

The web app imports all five packages. The server imports `feed`, `directory`, `changes` and `context`. The conversations code imports `feed`, `directory`, `participants` and `context`. The socket protocol package imports `feed` and `context`.

Each package has one root import named `@opencrane/protocol-chat-<folder>`, which exposes `src/<folder>.ts` directly. The `feed`, `directory` and `context` packages also have a `/types` import for shared types.

## Boundaries

These packages check the shape of data. Access, storage, delivery and spending decisions are made elsewhere.

Two related contracts have their own homes. ChatGPT plan refusals and offer identifiers are in `@opencrane/protocol-models-chatgpt/plan`. The link from a child chat to its parent is in `@opencrane/protocol-conversations-children/origin`.

## How to check them

Run the type check for the package you changed.

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/feed
nice -n 10 npm run typecheck -w libs/protocol/chat/directory
nice -n 10 npm run typecheck -w libs/protocol/chat/participants
nice -n 10 npm run typecheck -w libs/protocol/chat/changes
nice -n 10 npm run typecheck -w libs/protocol/chat/context
```

The `feed`, `directory` and `context` packages also have tests.

```sh
nice -n 10 npx vitest run libs/protocol/chat/feed
nice -n 10 npx vitest run libs/protocol/chat/directory
nice -n 10 npx vitest run libs/protocol/chat/context
```
