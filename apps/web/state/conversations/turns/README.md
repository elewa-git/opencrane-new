# Messages and assistant replies

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Messages and assistant replies

**Following an assistant's work**

Send a request → **Build the transcript** → Read the answer and actions

An assistant's answer may involve several files and tools. This part gathers the saved
messages and activity reports into one readable transcript, so a member can review the
recorded work beside each reply.

## What it is responsible for

Keep each reply with its input, files and recorded tool actions.
Explain an incomplete reply without treating an interrupted turn as finished.

## Main files

- [Transcript](chat-state.ts) builds the [turns](chat-state.types.ts) for the screen.
- [Tool activity](activity/README.md) pairs each call with its finish report.
- [Failures](turn-failure.ts) explain incomplete and refused work.
- [Announcements](chat-announcement.ts) describe changes for screen readers.

## How it connects

The workspace shows these messages and announces live changes to people using screen
readers.

The [session](../session/chat-session.store.ts) supplies the authorised rows. The
[workspace](../../../src/app/features/conversations/workspace/README.md) shows
the resulting messages and announces live changes. The [saved file reader](../../files/records/README.md)
supplies the checked attachments and rejected screenshots.

### Business logic

```mermaid
flowchart TD
  decision{"Was the turn interrupted?"} -->|Yes| yesPath["Explain why it is incomplete"]
  decision -->|No| noPath["Show the reply"]
```

- Each reply stays with its input, files and recorded tool actions.
- An interrupted turn is shown as incomplete and carries an explanation.

## How to run or test it

Run the [transcript checks](chat-state.spec.ts) and
[activity checks](../../../src/app/features/conversations/workspace/panel/README.md).
