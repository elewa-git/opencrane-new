# Shutdown sequence

Finish stopping the private services that share a silo's resources.

## What it is responsible for

Preserve operation order and report errors after all steps finish.

## Main files

[shutdown.ts](shutdown.ts) runs each operation and collects failures.

## How it connects

The launcher and gateway supply their own operations. This module only
calls those functions and uses the JavaScript runtime.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
