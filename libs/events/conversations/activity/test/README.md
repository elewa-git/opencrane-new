# Native refusal tests

Pin the safe fields for a request the Computer cannot grant.

## What it is responsible for

Verify that each known request kind and refusal can be saved. Keep request
text and permissions out of refusal records.

## Main files

[Native request tests](native-request.test.ts) exercise valid combinations,
an unexpected field, an unrecognised kind and an attempted approval.

## How it connects

The examples compare the [report names](../../reports/src/native.ts) with
independent values before exercising the [saved checks](../src/native-request.ts).

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/activity/test`.
