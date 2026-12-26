# Verification agent checks

Exercise the paid test without a real provider or a charge.

## What it is responsible for

Check the destination, request body, permission and budget details before dispatch.

## Main files

[agent.test.ts](agent.test.ts) records a single request and returns a redirect.
It also checks that an incomplete attempt makes no request.

## How it connects

The tests replace the network call with a local response. They use the
[agent](../src/agent.ts) with an independent example of the expected request.

## How to run or test it

Run `nice -n 10 npx vitest run libs/agents/verification/test` from the root.
