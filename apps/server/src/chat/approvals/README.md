# Tool approvals in chat

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Tool approvals in chat

**Approving an assistant's tool use**

Assistant requests a tool → **Review the waiting call** → Computer receives the decision

An assistant may need a person's permission before using a tool. This step shows the waiting
request to a member who may review it, saves their answer and tells the computer whether to
continue.

## What it is responsible for

Show only requests the member may review. Match a saved decision to the
original call before sending it over the open connection.

## Main files

[HTTP routes](approvals.ts) list pending requests and record decisions.
[Computer messages](bridge-approvals.ts) carry the decision back to the
waiting turn. [Call status](bridge-retained-call.ts) checks whether the
computer still has the original request after a reconnect.

## How it connects

The chat connection carries each saved decision back to the turn that is waiting for it.

[Tools](../../../../../libs/tools/approvals/README.md) owns the checks on the
saved call. The [chat bridge](../bridge.ts) owns the live connection.
See the [status contract](../README.robot.md#original-call-status) for
the reply fields.

### Business logic

- Members see only the requests they may review.
- Each decision must match the original call before it is sent.
- After a reconnect, the server checks whether the computer still holds the original
  request.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools/bridge-approvals.test.ts
```
