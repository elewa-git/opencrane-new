# Conversation source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Main](../README.md) › Conversation source

**Chat lookups for assistants, colleagues and history**

Server needs verified chat details → **Run the matching lookup** → Return permitted results or report an unavailable check

Server uses this source code to check an assistant before a new chat, filter colleagues for
chat, include a completed welcome in a chat list and check a saved command during a retry.
Sibling packages under [Conversations](../../README.md) create sessions, save messages and
build full history pages.

## What it is responsible for

Check assistant access and paying group before session creation, filter active permitted
colleagues, decide welcome list inclusion and delay, and verify a caller's own saved command
within visible history.

## Main files

- [Declared module paths](../package.json) expose the public lookup entry points.
- [Assistant creation lookup](sessions/session-creation.ts) (`assistantCreationDetails`) under
  [Sessions](sessions/README.md) checks permission before reading the assistant and refuses a
  different paying group.
- [Welcome list lookup](turns/history/list-welcome.ts) (`welcomeListChoice`) under
  [Turns](turns/README.md) includes a completed welcome with its own archive choice and delays
  the list only when an unseen change could affect that row.
- [History and colleague lookups](turns/history/reads.ts) (`colleagues`, `chatChange`) under
  [Turns](turns/README.md) filter active colleagues and check saved commands within visible
  history.

## How it connects

[Server](../../../../apps/server/src/chat/routes.ts) calls these lookups using its database,
[People](../../../people/README.md), [Authz](../../../authz/README.md) and
[Event Store](../../../event-store/README.md) connections. [Public imports](../package.json)
and [the contracts](../README.robot.md) list the lookup entry points.

Surrounding steps live in sibling packages. [Writes](../../writes/README.md) saves chat
commands and checks reused ids. [Participation](../../participation/README.md) checks
membership and permission, [Groups](../../groups/README.md) checks participant changes and
[Closure](../../closure/README.md) closes chats. [Private chat access](../../sessions/access/README.md)
checks private sessions, [Visible history](../../history/public/README.md) builds chat lists
and full history pages and [Turns](../../turns/README.md) orders Stop requests and reports.

### Business logic

- Assistant lookups check permission before reading the assistant and refuse a different
  paying group.
- Colleague lookups exclude inactive members, skip refused colleagues and report an
  unavailable access check.
- Welcome lookups delay the chat list only when an unseen change could affect the welcome
  row.
- Saved command lookups stay within history visible since the member joined and recover
  only the caller's own message or close as the read table catches up.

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
