# Shutdown sequence

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Private service shutdown](../README.md) › Shutdown sequence

**Stopping a silo's private services**

Receive the closing steps → **Run them in order** → Report any failures

Several private services share a silo's resources, so one failed closing step should not
leave the others running. This code works through the whole shutdown list and remembers
anything that went wrong.

## What it is responsible for

Preserve operation order and report errors after all steps finish.

## Main files

[shutdown.ts](shutdown.ts) runs each operation and collects failures.

## How it connects

The private launcher and Agent Gateway supply the closing operations, then receive any
errors after the last one finishes.

The launcher and gateway supply their own operations. This module only
calls those functions and uses the JavaScript runtime.

### Business logic

- Every operation runs in the supplied order, even when an earlier one fails.
- Errors are held until the end so the caller sees the result of the complete shutdown.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
