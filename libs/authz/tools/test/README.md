# Tool access examples

Show when a second agent may call the same tool without waiting for a new review.

## What it is responsible for

Check the changes a caller may accept while another tool call starts.

## Main files

[Position tests](mcp-position.test.ts) cover concurrent admissions, changed
policy, missing history, other silos and unrelated grants.

## How it connects

The tests control the reads from a local NATS fixture and call
[the access checks](../src/mcp-position.ts) with a fixed deadline.

## How to run or test it

Use the [test command](../README.md#how-to-run-or-test-it) from the repository root.
