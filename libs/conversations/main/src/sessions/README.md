# Session access and history

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Main](../../README.md) › [Conversation source](../README.md) › Session access and history

**Opening a chat with an assistant**

Member chooses an assistant → **Check access to the session** → Select history for the reply

Several colleagues can use the same group assistant while keeping their own private chats.
The session checks decide who may open a session and which earlier words the assistant may
use.

## What it is responsible for

Keep private exchanges with the person who asked. A colleague with access to
the same group assistant cannot open or continue that private chat.
For a shared session, use the history available at the first saved start
of the turn, even after a retry. An unfinished reply or one whose output
was lost appears as incomplete.

## Main files

- [Personal chat](personal-chat.ts) checks both model grants before looking up a payment option.
- [Plan access](plan-access.ts) checks those grants again before Server confirms a personal choice.
- [Personal chat settings](personal-chat.types.ts) describe the options Server supplies
  when checking which models a member may use.
- [context.ts](context.ts) looks up a member and checks their assigned assistant.
- [memory-admission.ts](memory-admission.ts) explains why private Memory is disabled in chat.
- [session-creation.ts](session-creation.ts) checks permission to use the assistant
  and whether the requested payer matches its settings.
- [private-session.ts](private-session.ts) checks the requester and their access to a group assistant.
- [private-context.ts](../../../context/src/private-context.ts) excludes other people's questions and
  assistant replies from turns that used Memory.
- [shared-context.ts](../../../context/src/shared-context.ts) stops at the first start of the current turn.
- [Public ids](public-id.ts) keeps internal routine ids out of public chat requests.
  Routes, live updates and Computer viewing import this check from
  `@opencrane/conversations/public-id`.

## How it connects

[Server](../../../../../apps/server/src/chat/routes.ts) uses
`@opencrane/conversations/private-session` to check access. When a member
loses permission to spend, they can still read or stop their own session if
they keep access to the assistant. [People](../../../../people/README.md)
checks membership. [Authz](../../../../authz/README.md) checks permissions
in OpenFGA.

[Server](../../../../../apps/server/src/chat/commands/personal-chat-setup.ts)
checks whether the member has finished their welcome. An unavailable
personal model leaves the organisation's choice intact when its grants
and spending limit allow a message.

When [Server prepares a turn](../../../../../apps/server/src/chat/credentials/turn-credentials.ts),
it checks the [session settings](../../../../events/main/src/session-configuration.ts)
and loads the chat through Event Store. The context readers work on the
supplied events in memory.
If the session type conflicts with the saved turn, Server refuses to prepare its history.

### Business logic

```mermaid
flowchart TD
  decision{"Did this member start the private chat?"} -->|Yes| yesPath["Check assistant access"]
  decision -->|No| noPath["Refuse to open it"]
```

<details>
<summary>Technical details</summary>

Check who can open a private session and which earlier words the assistant may use.

See [Conversation source](../README.md) for the surrounding code.

</details>

## How to run or test it

Run [the assignment tests](../../../../../apps/server/test/conversations/access/chat-context-live.test.ts)
to check when an assistant appears in chat and when access is lost.
Run [the private context test](../../../context/test/private-context.test.ts)
from the repository root. This test uses in-memory exchanges.
The [group assistant test](../../../../../apps/server/test/conversations/shared/shared-assistant.test.ts)
uses the [local test services](../../README.robot.md#tests).

```sh
nice -n 10 npx vitest run libs/conversations/context/test/private-context.test.ts
nice -n 10 npx vitest run apps/server/test/models/plans/personal-chat-setup.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/shared/shared-assistant.test.ts
```
