# Conversation turns

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Main](../../README.md) › [Conversation source](../README.md) › Conversation turns

**Finding colleagues and saved messages**

Member opens or returns to a chat → **Look up what this member may see** → Caller receives the permitted result

A member may lose the connection before learning whether a message was saved. The lookups
in this folder help the caller find that record, suitable colleagues and the member's
completed welcome.

## What it is responsible for

Keep each lookup within what the member may see. The [history folder](history/README.md)
holds all the code here.

## Main files

- [Chat history](history/README.md) explains the colleague, saved record and welcome lookups.

## How it connects

The colleague lookup checks each person through
[Participation](../../../participation/README.md). Other packages handle the turn itself.

- [Saving chat commands](../../../writes/README.md) adds accepted messages to the conversation.
- [Turn admission](../../../admission/main/README.md) checks access, restrictions and budget.
- [Preparing assistant turns](../../../bridge/README.md) chooses the next message for a Computer.

### Business logic

- Colleague results include other joined members who pass the Participation check.
- Saved record checks use the history visible since the member joined.

<details>
<summary>Technical details</summary>

A turn is the work an assistant does in response to a message.

See [Conversation source](../README.md) for the surrounding code.

</details>

## How to run or test it

The [budget refusal restart test](../../../../../apps/server/test/budgets/stops/budget-refusal-restart.test.ts)
covers the surrounding [budget refusal package](../../../admission/refusals/README.md).
Run it from the repository root with the [test services](../../README.robot.md#tests).
The [history guide](history/README.md#how-to-run-or-test-it) lists more tests.

```sh
nice -n 10 npx vitest run apps/server/test/budgets/stops/budget-refusal-restart.test.ts
```
