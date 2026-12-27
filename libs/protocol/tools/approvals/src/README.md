# Review and decision checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool approval cards](../README.md) › Review and decision checks

**Approving an assistant's action**

Assistant waits for approval → **Check card and choice** → Record the decision

A member needs a complete and readable card before deciding on a tool call. These checks
cover the card, the page that contains it and the choice sent back. They also check the
notice that links an approval to its conversation and turn.

## What it is responsible for

Check the card, the page containing it and the member's choice.
Leave access checks and recording the decision to Server.

## Main files

The [waiting notice](waiting.ts) identifies the approval, conversation and turn.
Server checks these fields before it reads a decision.
The [approval module](approvals.ts) checks a page before a store replaces its
cards. It checks the decision separately from the reply.
The [card and decision types](approvals.types.ts) come from those checks.

## How it connects

Server checks the waiting notice before reading a decision, and the Web store checks a page
before replacing its cards.

The [request](../../../../events/tools/approval-requests/src/approval-request.ts) defines the reviewed digest.
The [cancellation record](../../../../events/tools/approvals/README.md)
defines the reasons a member can see. [Record](../../../record/receipts/README.md)
defines the save status.

### Business logic

- The decision is checked separately from the reply that follows it.
- Access checks and recording the decision remain with Server.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-approvals` at the root.
