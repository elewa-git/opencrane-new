# Reviewing a requested action

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Tools](../../../README.md) › [Tool approvals in a conversation](../../README.md) › [Showing tool decisions](../README.md) › Reviewing a requested action

**Approving an assistant's action**

Open the request from its card → **Review the action and destination** → Check when the permission would expire

Before approving a request, a person needs to know exactly what will be sent and where it
will go. This drawer sets out those details, names the requester and shows when the
permission would expire.

## What it is responsible for

Show only what the saved review supplies. Identify the requester without
exposing an internal account identifier.

## Main files

The [review](approval-ledger.component.ts) chooses the requester label.
The [template](approval-ledger.component.html) pairs the label with the
saved tool details and the [styles](approval-ledger.component.css) arrange them.

## How it connects

Approval cards open the drawer, which shows times in the same time zone as the conversation.

[Approval cards](../../README.md) open this review. The
[shared time formatter](../../../../../../../state/presentation.ts)
shows dates in the same time zone as the conversation.

### Business logic

- Only details supplied by the saved review appear.
- The requester is identified without exposing an internal account identifier.

## How to run or test it

Use the [card tests](../../README.md#how-to-run-or-test-it) to check the
target, identity and destination in the drawer.
