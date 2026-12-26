# Tool approvals in chat

Let a member review a waiting call and tell the computer whether it may continue.

## What it is responsible for

Show only requests the member may review. Match a saved decision to the
original call before sending it over the open connection.

## Main files

[HTTP routes](../approvals.ts) list pending requests and record decisions.
[Computer messages](../bridge-approvals.ts) carry the decision back to the
waiting turn. [Call status](bridge-retained-call.ts) checks whether the
computer still has the original request after a reconnect.

## How it connects

[Tools](../../../../../libs/tools/approvals/README.md) owns the checks on the
saved call. The [chat bridge](../bridge.ts) owns the live connection.
See the [status contract](../README.robot.md#original-call-status) for
the reply fields.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools/bridge-approvals.test.ts
```
