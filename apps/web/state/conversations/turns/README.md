# Messages and assistant replies

Turn saved messages and activity reports into a transcript for the member.

## What it is responsible for

Keep each reply with its input, files and recorded tool actions.
Explain an incomplete reply without treating an interrupted turn as finished.

## Main files

- [Transcript](chat-state.ts) builds the [turns](chat-state.types.ts) for the screen.
- [Tool activity](activity/README.md) pairs each call with its finish report.
- [Failures](turn-failure.ts) explain incomplete and refused work.
- [Announcements](chat-announcement.ts) describe changes for screen readers.

## How it connects

The [session](../session/chat-session.store.ts) supplies the authorised rows. The
[workspace](../../../src/app/features/conversations/workspace/README.md) shows
the resulting messages and announces live changes. The [saved file reader](../../files/records/README.md)
supplies the checked attachments and rejected screenshots.

## How to run or test it

Run the [transcript checks](chat-state.spec.ts) and
[activity checks](../../../src/app/features/conversations/workspace/panel/README.md).
