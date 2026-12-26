# Tool approvals in a conversation

When an assistant needs permission to use a tool, everyone in the conversation
can read what it wants to do. Only the requester can approve or deny it.
The decision applies to the action shown on the card.

## What it is responsible for

- Show the action, missing details and likely consequences before the requester decides.
- Keep a decision locked until Server confirms what happened. A status check
  must never send the decision again.
- Show when permission was used, whether the tool replied and why a request ended.
- Keep keyboard focus on the same request when its decision controls disappear.

## Main files

[Approval cards](approvals.component.ts) appear above the chat composer.
[Decision status](elements/README.md) gives the requester
a reference to check a lost reply. A [finished card](elements/outcome/approval-terminal-line.component.ts)
opens the [saved times](elements/ledger/approval-ledger.component.ts) in a drawer.
[Focus handling](elements/approval-focus.ts) returns the person to the right control.
The view sends clicks to [the card store](../../../../../state/tools/approvals/approval-cards.store.ts)
and displays its latest checked results.

## How it connects

[Chat](../../conversations/workspace/README.md) supplies the conversation, viewer and stopped
turns. [Approval state](../../../../../state/tools/approvals/README.md) decides
when the requester needs to act again. [Server](../../../../../../server/src/chat/README.md)
checks access and records the choice. The assistant runs an authorised call
through the Agent Gateway. The browser sends no tool calls.

## How to run or test it

Run the [decision](approvals.component.spec.ts) and
[personal choice](approval-tool-choices.spec.ts) tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/approvals/*.spec.ts'
```
