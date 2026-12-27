# Confirming a conversation close

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Conversation controls](../README.md) › Confirming a conversation close

**Closing a conversation**

Choose a conversation → **Confirm the permanent close** → Check the saved result

Closing a conversation is permanent, so a member needs a moment to check they picked the
right one. This dialog shows the conversation name and offers a way to cancel before
anything is requested.

## What it is responsible for

Keep confirmation tied to the selected conversation. Restore keyboard focus
when the dialog closes.

## Main files

The [component](close-review-dialog.component.ts) keeps the opening button
beside the [confirmation sheet](close-review-dialog.component.html).

## How it connects

The assistant workspace and direct chat open this dialog for the selected conversation, then
use the answer to send or drop the request.

The [workspace](../../workspace/README.md) and [direct chat](../../direct/README.md)
supply the selection. The [close review](../../../../../../state/conversations/controls/close-review.store.ts)
keeps the original request when the response goes missing.

### Business logic

```mermaid
flowchart TD
  decision{"Does the member confirm?"} -->|Yes| yesPath["Request permanent close"]
  decision -->|No| noPath["Conversation stays open"]
```

- Confirmation applies only to the conversation that was selected.
- Cancelling leaves the conversation open and returns keyboard focus to where it was.
- If the response goes missing, the original request is kept so its result can be checked.

## How to run or test it

Run the [conversation checks](../README.md#how-to-run-or-test-it).
Check that cancelling the dialog leaves the conversation open.
