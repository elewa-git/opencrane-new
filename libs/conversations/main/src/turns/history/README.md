# Chat history

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Conversations](../../../../README.md) › [Main](../../../README.md) › [Conversation source](../../README.md) › [Conversation turns](../README.md) › Chat history

**Reading and continuing a chat**

Member opens or returns to a chat → **Look up colleagues, saved records and the welcome** → Caller receives the permitted result

A member may look for a colleague or wonder whether a message was saved when the
connection dropped. These readers find the answer within what that member can see.

## What it is responsible for

Find joined colleagues for chat and check whether a command was saved. Decide whether
the member's completed welcome belongs in their chat list.

## Main files

- [reads.ts](reads.ts) finds permitted colleagues and looks up saved chat commands.
- [list-welcome.ts](list-welcome.ts) selects the member's completed welcome for their chat list.

## How it connects

[Visible conversation history](../../../../history/public/README.md) selects the messages
and summaries a member can see. [Turn history and replies](../../../../history/replies/README.md)
prepares the history for an assistant's turn.

The [command reader](reads.ts) looks for command state in the conversation feed. If that table
is behind, it looks for the caller's own message or close.

[Participation](../../../../participation/README.md) checks each possible colleague.
[Authz](../../../../../authz/README.md) confirms whether membership changes have taken effect.

[Preferences](../../../../preferences/README.md) saves the member's archive choices.
The welcome has its own archive choice in the chat list.

### Business logic

```mermaid
flowchart TD
  decision{"Does Participation allow this joined member?"} -->|Allowed| include["Include the colleague"]
  decision -->|Refused| skip["Skip the colleague"]
  decision -->|Check unavailable| report["Report the unavailable check"]
```

- A saved command must fall within the history visible since the member joined.
- An unseen welcome completion or archive change throws an applying error back to the caller.
- Other unseen changes leave the welcome row readable.

<details>
<summary>Technical details</summary>

`colleagues` reads the joined members table and leaves out the caller. `chatChange` checks a
saved command. `welcomeListChoice` reads a personal table and checks saved events to decide
how the completed welcome appears in the list.

See [Conversation turns](../README.md) for the surrounding code.

</details>

## How to run or test it

The [chat summary test](../../../../../../apps/server/test/conversations/summary/chat-summary.test.ts)
covers the surrounding [history summary package](../../../../history/summary/README.md).
Run it from the repository root with the local NATS test server installed.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```

With the Server test services, run the [access tests](../../../../../../apps/server/test/conversations/access/permissions/chat-access-regression.test.ts)
to check removal while loading history. The
[initial delivery tests](../../../../../../apps/server/test/memory/delivery/initial/release/credentials.test.ts)
cover the surrounding [turn history and replies package](../../../../history/replies/README.md).
They check that a reply too large to send releases no pass.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/access/permissions/chat-access-regression.test.ts
nice -n 10 npx vitest run apps/server/test/memory/delivery/initial/release/credentials.test.ts
```

The [bridge control test](../../../../../../apps/server/test/computers/control/bridge/bridge-control.test.ts)
covers the surrounding Computer controls. It checks that closing a chat stops active work
and leaves finished turns alone.

```sh
nice -n 10 npx vitest run apps/server/test/computers/control/bridge/bridge-control.test.ts
```

Check lost replies, rejoining and changes to the
welcome row with the [list tests](../../../README.robot.md#chat-lists-and-personal-choices).
