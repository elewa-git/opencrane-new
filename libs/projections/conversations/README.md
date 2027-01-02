# Conversation projections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Conversation projections

**Finding and resuming conversations**

Join or start a chat → **Index chats and requests** → Check access and continue

Members need to find the chats they can still read. They may also confirm a side
conversation just before the service is interrupted. This part keeps joined chats in
activity order and makes unfinished requests easy to find again.

## What it is responsible for

Read current joins in activity order. Keep unfinished requests searchable while the conversation feed continues
to show messages. Save each member's list choices and keep conversation keys locked.

## Main files

[Conversation list](list/README.md) finds possible matches and checks for
changes to the visible rows.

[Child requests](children/README.md) records which requests still need
attention and which attempts have failed.

[Conversation feed](feed/README.md) keeps the history and chat lists that may appear in chat.

[List preferences](preferences/README.md) saves a member's choice to archive or read a chat.

[Decision index](decisions/README.md) checks that no chat facts are missing and returns them in order.

[Key storage](key-custody/README.md) locks each conversation key and saves it for later reading.

## How it connects

The background worker updates the request index beside the main conversation feed, and the
recovery reader uses it to find the original request.

[Ops](../../../apps/ops/src/projector/README.md) runs the index alongside the
[conversation feed](feed/README.md). The
[recovery reader](../../conversations/children/recovery/src/recover-child-requests.ts)
checks the original event and current permissions.

### Business logic

```mermaid
flowchart TD
  decision{"Is the request still unfinished?"} -->|Yes| yesPath["Keep it searchable"]
  decision -->|No| noPath["Remove it from the index"]
```

- Unfinished requests stay searchable while the conversation feed continues to show
  messages.
- Finding a request does not restart it, because recovery first checks the original event
  and current permissions.

<details>
<summary>Technical details</summary>

A member needs to find the conversations they can still read.
A request to start a side conversation can be interrupted after the member
has already confirmed it. The server needs a way to find that request again.

</details>

## How to run or test it

Run the [list tests](list/README.md#how-to-run-or-test-it)
and the [request and recovery checks](children/README.md#how-to-run-or-test-it).
