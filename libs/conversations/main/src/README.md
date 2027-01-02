# Conversation source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Main](../README.md) › Conversation source

**Chat lookups for assistants, colleagues and history**

Server needs verified chat details → **Run the matching lookup** → Return permitted results or report an unavailable check

Use this guide to find the code behind a chat lookup. Three modules hold four public
functions, grouped into session and turn folders. Sibling packages under
[Conversations](../../README.md) create sessions and save messages.

## What it is responsible for

Hold the lookup code and its public entry points. Each function returns its result or error
to the caller.

## Main files

- [Declared module paths](../package.json) expose the public lookup entry points.
- [Assistant creation lookup](sessions/session-creation.ts) (`assistantCreationDetails`) under
  [Sessions](sessions/README.md) checks permission, then reads the assistant's creation event.
- [Welcome list lookup](turns/history/list-welcome.ts) (`welcomeListChoice`) under
  [Turns](turns/README.md) reads the member's welcome row and checks saved events.
- [History and colleague lookups](turns/history/reads.ts) (`colleagues`, `chatChange`) under
  [Turns](turns/README.md) read joined members and command state.

## How it connects

[Server](../../../../apps/server/src/chat/routes.ts) calls these lookups using its database,
[Authz](../../../authz/README.md) and [Event Store](../../../event-store/README.md)
connections. [Participation](../../participation/README.md) validates each possible colleague.
[People](../../../people/README.md) supplies an imported type for options and an error class.

[Public imports](../package.json) and [the contracts](../README.robot.md) list the lookup
entry points.

### Business logic

- Assistant permission is checked before its creation event is read.
- Authz also confirms whether membership changes have taken effect.
- The caller handles an applying error when a table is missing a change that matters.

<details>
<summary>Technical details</summary>

Each lookup runs inside Server using the connections supplied by the caller and returns
its checked result.

See [Main](../README.md) for the package guide and [Conversations](../../README.md) for
the surrounding domain.

</details>

## How to run or test it

Check these lookup files from the repository root with
`nice -n 10 npm run typecheck -w libs/conversations/main`.
[The chat summary test](../../../../apps/server/test/conversations/summary/chat-summary.test.ts)
covers surrounding server summary flows and needs the local NATS test server installed.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```
