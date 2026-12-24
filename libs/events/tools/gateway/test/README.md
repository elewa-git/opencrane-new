# Gateway route examples

Check how a publication request differs from proof that a process loaded its routes.

## What it is responsible for

Check the generation, renderer version and digests. Reject receipts for the wrong record.

## Main files

[Gateway configuration examples](gateway-configuration.test.ts) keep wire values independent.

## How it connects

These examples use the [validators](../src/gateway-configuration.ts) without a running process.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/tools/gateway/test` at the root.
