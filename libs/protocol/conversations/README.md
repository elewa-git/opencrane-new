# Conversation messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Conversation messages

**Finding and opening conversations**

Open the conversation list → **Identify each conversation** → Show its participants

A member's list can include a chat with one colleague, a group or an assistant. The browser
must tell them apart before it shows who is taking part. These messages describe each row,
along with searches, saved changes and the composer's starting mode.

## What it is responsible for

Check the fields exchanged when a member opens the conversation list.
Identify saved changes in the transcript and command receipts.

## Main files

[Side conversations](children/README.md) checks the review, start and retry of a request.
[List requests](list/README.md) name recent and archived conversations and check search filters.
They also check the archive and read commands for a join.
[Chat list checks](main/README.md) describe each kind of conversation row.
[Transcript names](transcript/README.md) identify changes the browser can display or use as receipts.
[Session defaults](main/src/session-defaults.ts) choose the initial mode for the composer.

## How it connects

Protocol combines the checked rows with the welcome entry and the marker for the next page.

[Protocol](../README.md) combines the rows with the welcome entry and the next page
cursor. [Conversation events](../../events/conversations/README.md) supplies the
identifier and participant checks shared with replay.

### Business logic

- Recent and archived conversations have separate names.
- An archive or read command must name the membership it is meant to change.
- Side conversations have their own review, start and retry checks.

<details>
<summary>Technical details</summary>

Web needs to distinguish a single colleague, a group and an assistant before
showing the participants in a conversation.

</details>

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-conversations` at the root
and `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/children/test`
for review and retry examples.
