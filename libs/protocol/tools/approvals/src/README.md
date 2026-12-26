# Review and decision checks

Describe the fields a member sees when a tool call needs approval.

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

The [request](../../../../events/tools/approval-requests/src/approval-request.ts) defines the reviewed digest.
The [cancellation record](../../../../events/tools/approvals/README.md)
defines the reasons a member can see. [Record](../../../record/receipts/README.md)
defines the save status.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-approvals` at the root.
