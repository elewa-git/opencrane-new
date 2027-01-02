# Tool access examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Tool access after approval](../README.md) › Tool access examples

**Testing tool access checks**

Start a local NATS test service → **Control which events are read** → Check whether the call may continue

An approved tool call should not lose its approval because a separately approved call starts
on the same server. These tests check that, and that the call is stopped when a policy or
permission grant has changed or the event history is incomplete.

## What it is responsible for

Check the changes a caller may accept while another tool call starts.

## Main files

[Position tests](mcp-position.test.ts) cover concurrent admissions, changed
policy, missing history, other silos and unrelated grants.

## How it connects

The tests control the reads from a local NATS fixture and call
[the access checks](../src/mcp-position.ts) with a fixed deadline.

<details>
<summary>Technical details</summary>

Show when a second agent may call the same tool without waiting for a new review.

</details>

## How to run or test it

Use the [test command](../README.md#how-to-run-or-test-it) from the repository root.
