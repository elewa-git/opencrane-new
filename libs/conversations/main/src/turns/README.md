# Conversation turns

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Main](../../README.md) › [Conversation source](../README.md) › Conversation turns

**Getting a reply from an assistant**

Member's message is saved → **Check the turn can start** → Computer begins the work

A turn is the work an assistant does in response to a message. Conversations matches every
reply, Stop and spending refusal to the request that caused it, so work is not linked to the
wrong person or chat.

## What it is responsible for

Match replies, Stops and spending refusals to the original request.
A person may ask an assistant to work in a side conversation. Keep that
conversation waiting until its saved start conditions match.

## Main files

- [Messages](messages/README.md) saves requests and gives Stop priority over waiting reports.
- [History](history/README.md) loads visible pages and finds the original message after a retry.
- [Side conversations](children/README.md) cover assistant starts and sharing a reviewed answer.
- [child-access.ts](child-access.ts) verifies access inherited from the parent conversation.
- [group-close-access.ts](group-close-access.ts) checks who can close a group after its creator leaves.
- [session-auth.ts](session-auth.ts) checks that a chat session is current and belongs to this silo.
- [Report checks](../../../reports/src/computer-report.ts) select the fields for each saved event.
  The [report type](../../../reports/src/computer-report.types.ts) follows the
  [validator](../../../reports/src/computer-report.schema.ts), which preserves the saved field order.
- [Computer messages](../../../frames/src/computer-frame.ts) expose only the [type](../../../frames/src/computer-frame.types.ts)
  until Server checks the full report or receipt.
- [bridge-report-kind.ts](bridge-report-kind.ts) identifies routine starts and private process endings.
- [tool-delivery.ts](tool-delivery.ts) keeps the same tool list when a message is sent again.
- [turn-threads.ts](turn-threads.ts) keeps a thread with its original requester and conversation.
- [turn-authority.ts](turn-authority.ts) checks that the person requesting a turn is still a member.
- [admission.ts](admission.ts) checks the payer, requester and spending limit for a turn.
  The [stored turn validator](admission.schema.ts) checks which turn the computer started.
  The [admission types](admission.types.ts) distinguish a message request from the chosen mode.
- [Assistant session checks](../../../turns/src/agent-session.ts) confirm that
  an assistant belongs in the chat. [Report refusals](../../../turns/src/report-rejected.ts)
  identify mistakes that reconnecting cannot fix.
- [budget-refusal.ts](budget-refusal.ts) records that a spending limit prevented a turn.

## How it connects

[Server](../../../../../apps/server/src/chat/turns/bridge-turn-admission.ts) checks whether
a turn can start. When it tries again, [Budget stops](../../../../budgets/stops/README.md)
checks whether the original allowance still applies. If the decision
cannot be saved after a budget refusal,
[reconnection](../../../../../apps/server/src/chat/bridge/bridge-resume.ts) asks this library
to verify the computer's saved turn ending. It uses Event Store to recover the
missing refusal. A conflicting record stops recovery.

### Business logic

- The requester must still be a member, and the payer and spending limit must be accepted.
- A missing budget refusal can be recovered from the saved ending, but a conflicting record
  stops recovery.

<details>
<summary>Technical details</summary>

A turn is the work an assistant does in response to a message.

See [Conversation source](../README.md) for the surrounding code.

</details>

## How to run or test it

Run [the budget refusal restart test](../../../../../apps/server/test/budgets/stops/budget-refusal-restart.test.ts)
from the repository root with the [test services](../../README.robot.md#tests).

```sh
nice -n 10 npx vitest run apps/server/test/budgets/stops/budget-refusal-restart.test.ts
```
