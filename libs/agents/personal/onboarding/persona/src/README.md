# Personal assistant instructions

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Agents](../../../../README.md) › [Personal agents](../../../README.md) › [Personal onboarding](../../README.md) › [Personal assistant instructions](../README.md) › Source

**Joining an organisation**

Complete four survey answers → **Build a draft** → Member approves a version

Four short survey answers need to become instructions that an assistant can follow. This
code labels the answers, builds a draft and checks the text. Later, it supplies the version
the member approved for an eligible turn in personal chat.

## What it is responsible for

Check the size and characters of a draft, the identity of the personal assistant and the
member’s current access. Leave approval and revision writes to the survey commands.

## Main files

- [persona.ts](persona.ts) labels the saved answers and checks the resulting text.
- [Reader inputs](approved-persona.types.ts) describe access and identity for one turn.
- [approved-persona.ts](approved-persona.ts) checks ownership and supplies the approved revision.

## How it connects

The survey uses the draft for the member's review, while Server uses the approved text
during chat.

[Survey commands](../../survey/README.md) request the draft. The [Server chat
bridge](../../../../../../apps/server/src/chat/turns/bridge-conversation.ts) requests approved
text when a personal turn starts. Both use [saved progress](../../main/README.md) in the event
store.

### Business logic

```mermaid
flowchart TD
  decision{"Is this version approved and the turn eligible?"} -->|Yes| yesPath["Supply the text for this turn"]
  decision -->|No| noPath["Withhold the text"]
```

- The assistant's identity, its ownership and the member's current access are checked before
  approved text is supplied.
- Approving instructions covers that version of the text only, and does not approve a chat
  or the use of any tool.
- Survey commands save the revisions and approvals, so this code only prepares and reads the
  text.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
