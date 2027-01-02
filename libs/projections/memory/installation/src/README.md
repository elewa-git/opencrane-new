# Checking a saved Memory review

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Memory projections](../../README.md) › [Memory installation review](../README.md) › Checking a saved Memory review

**Setting up built-in Memory**

Load the saved review → **Check reviewer and tools** → Return match or refusal

When tool history is rebuilt, an old Memory review needs to be checked again. This code
confirms who made the review, then compares it with the tool definitions OpenCrane knows.
Earlier installations remain readable even though they had a shorter tool list.

## What it is responsible for

Require an installation event and one exact list of tool definitions and choices.
Preserve the earlier single-tool list when replaying old events.

## Main files

[Memory policy review](memory-policy-review.ts) checks the reviewer first.
It then compares the policy, saved catalogue and individual tools.

## How it connects

The tool policy supplies the saved event, and the shared event definitions supply the lists
used for comparison.

[Tool policy](../../../tools/policy/src/tool-review.logic.ts) supplies the event.
[Events](../../../../events/memory/catalogue/src/memory-recall.ts) supplies the definitions.

### Business logic

- The reviewer is checked before the policy, catalogue and individual tools.
- Only an installation event with one exact list of definitions and choices is accepted,
  including the earlier single-tool list.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
