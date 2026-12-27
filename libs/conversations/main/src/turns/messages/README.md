# Chat messages

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Conversations](../../../../README.md) › [Main](../../../README.md) › [Conversation source](../../README.md) › [Conversation turns](../README.md) › Chat messages

**Sending a message in a chat**

Member sends or stops → **Check and save the command** → Confirm the saved result

A person may send a message, retry after losing the reply or stop an assistant part-way
through. Conversations checks the request and asks Event Store to save each action in the
right order.

## What it is responsible for

Check the sender, attachments and saved message before accepting a retry.
A member can attach one to 100 files. A post with no text needs at least one file.
The [saved message](../../../../../events/conversations/turns/README.robot.md)
uses the same upper limit and allows an empty list for text alone.
Only the person who requested a turn can stop it. Stop waits for active reports
to finish saving and then goes ahead of queued reports in that conversation.

## Main files

- [Bridge input](bridge-input.ts) chooses the next message and the files that
  were available when it was posted. It names the frame that starts a turn.
  A computer only confirms its own deliveries.
- [Bridge input types](bridge-input.types.ts) describe the session, saved chat rows
  and files used to prepare a turn.
- [Chat commands](commands.ts) check [submitted fields](../../../../commands/README.md)
  before handling conversation creation, messages, Stop and saved history.
- [display.ts](display.ts) selects the saved fields a chat page may show.

## How it connects

[Server](../../../../../../apps/server/src/chat/routes.ts) supplies a final access
check. The command loads the [saved facts](../history/chat-summary.ts) first.
It asks Event Store to append one event at the expected position, then verifies
the saved result. Changed retries cause a conflict. [Computer reports](../../../../../../apps/server/src/chat/reports/reports.ts)
and Stop share [the same write order](../../../../turns/src/write-priority.ts)
for each store and conversation.

### Business logic

```mermaid
flowchart TD
  decision{"Did this person request the turn?"} -->|Yes| yesPath["Check access before saving Stop"]
  decision -->|No| noPath["Refuse their Stop"]
```

- A post can carry up to 100 files and needs at least one when it has no text.
- A changed retry causes a conflict.
- Only the person who requested a turn can stop it, and Stop goes ahead of queued reports
  once active ones finish saving.

<details>
<summary>Technical details</summary>

A person can send a message, retry it after a lost reply or stop an assistant's response.

See [Conversation turns](../README.md) for the surrounding code.

</details>

## How to run or test it

Run [the write priority test](../../../../turns/test/write-priority.test.ts)
from the repository root. This test checks independent Stops in two chats.
The [saved upload checks](../../../../../../apps/server/test/conversations/bridge/access/saved-upload-guards.test.ts)
cover restrictions on shared assistant files.

```sh
nice -n 10 npx vitest run libs/conversations/turns/test/write-priority.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/bridge/access/saved-upload-guards.test.ts
```
