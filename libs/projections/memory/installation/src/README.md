# Checking a saved Memory review

Compare the installer’s review with the Memory tool definitions known to OpenCrane.

## What it is responsible for

Require an installation event and one exact list of tool definitions and choices.
Preserve the earlier single-tool list when replaying old events.

## Main files

[Memory policy review](memory-policy-review.ts) checks the reviewer first.
It then compares the policy, saved catalogue and individual tools.

## How it connects

[Tool policy](../../../main/src/tool-policy.ts) supplies the event.
[Events](../../../../events/main/src/memory-recall.ts) supplies the definitions.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
