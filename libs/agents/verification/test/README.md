# Verification agent checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Agents](../../README.md) › [Provider verification agent](../README.md) › Verification agent checks

**Enabling a model provider**

Prepare an example attempt → **Use a simulated local reply** → Compare the recorded request

A paid model test should go to the right place with the right permission and budget details.
These local tests check the request without contacting a real provider or creating a charge.
A failure could mean that the request is wrong, a redirect is followed or an incomplete
attempt still reaches the network.

## What it is responsible for

Check the destination, request body, permission and budget details before dispatch.

## Main files

[agent.test.ts](agent.test.ts) records a single request and returns a redirect.
It also checks that an incomplete attempt makes no request.

## How it connects

A pass shows that the request is built correctly, but only the separate paid check can show
whether a real model answers.

The tests replace the network call with a local response. They use the
[agent](../src/agent.ts) with an independent example of the expected request.

## How to run or test it

Run `nice -n 10 npx vitest run libs/agents/verification/test` from the root.
