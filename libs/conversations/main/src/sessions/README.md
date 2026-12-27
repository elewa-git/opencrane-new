# Session access and history

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Main](../../README.md) › [Conversation source](../README.md) › Session access and history

**Checking an assistant before opening a chat**

Member chooses an assistant → **Check permission and payer** → Caller receives the assistant's details or a refusal

Several colleagues can use the same group assistant while keeping their own private chats.
This lookup checks that the member may use the assistant. It also checks the payer when the
chosen configuration requires the one set for that assistant.

## What it is responsible for

Check permission before reading the assistant's details. Refuse a different payer when the
chosen configuration requires the assistant's payer.

[Private chat access](../../../sessions/access/README.md) checks who can open or change a chat.
[Turn history and replies](../../../history/replies/README.md) selects the earlier words
an assistant may use.

## Main files

- [session-creation.ts](session-creation.ts) holds the permission and payer checks and returns
  the assistant's details.

## How it connects

The caller supplies the member's choice and receives the assistant's details
or a refusal. [Authz](../../../../authz/README.md) checks permissions in OpenFGA.

[Personal chat setup](../../../sessions/personal/README.md) works out the available models and payers.
[Chat context](../../../sessions/context/README.md) prepares the details shown in a member's chat view.

### Business logic

```mermaid
flowchart TD
  permission{"May this member use the assistant?"} -->|Yes| required{"Does the configuration require the assistant's payer?"}
  permission -->|No| refuse["Refuse the request"]
  required -->|No| details["Return the assistant's details"]
  required -->|Yes| payer{"Does the requested payer match?"}
  payer -->|Yes| details
  payer -->|No| refuse
```

<details>
<summary>Technical details</summary>

`assistantCreationDetails` calls `actsFor` in Authz, then reads the saved `assistant.created`
event. It returns the details to its caller, and a sibling package creates the session.

See [Conversation source](../README.md) for the surrounding code.

</details>

## How to run or test it

These tests cover the packages around this lookup. Run them from the repository root.

Run [the assignment tests](../../../../../apps/server/test/conversations/access/chat-context-live.test.ts)
to check when an assistant appears in chat and when access is lost.
The [private context test](../../../context/test/private-context.test.ts)
checks history selection with in-memory exchanges.
The [personal setup test](../../../../../apps/server/test/models/plans/personal-chat-setup.test.ts)
covers [personal chat setup](../../../sessions/personal/README.md).
The [group assistant test](../../../../../apps/server/test/conversations/shared/shared-assistant.test.ts)
uses the [local test services](../../README.robot.md#tests).

```sh
nice -n 10 npx vitest run libs/conversations/context/test/private-context.test.ts
nice -n 10 npx vitest run apps/server/test/models/plans/personal-chat-setup.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/shared/shared-assistant.test.ts
```
