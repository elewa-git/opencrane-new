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

Other packages handle each stage of a turn.

- [Saving chat commands](../../../writes/README.md) adds accepted messages to the conversation.
- [Preparing assistant turns](../../../bridge/README.md) chooses the next message for a Computer.
- [Turn admission](../../../admission/main/README.md) checks access, restrictions and budget.
- [Turn membership and thread checks](../../../admission/authority/README.md) checks the requester and thread.
- [Recording budget refusals](../../../admission/refusals/README.md) saves a refusal caused by the budget.
- [Side conversation requests](../../../children/requests/README.md) covers starting a side chat.

### Business logic

- Colleague results include active members only.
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
