# Paid provider checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Agents](../../README.md) › [Provider verification agent](../README.md) › Paid provider checks

**Enabling a model provider**

Receive the reserved attempt → **Check the credentials** → Send one paid question

A listed model may still fail to answer, so an administrator can pay for a short test. This
code sends one fixed question to Agent Gateway after the cost has been reserved. A fixed
question and time limit keep the test small.

## What it is responsible for

Send one reserved attempt to the installed gateway. Reject missing credentials
and leave recovery to the caller.

## Main files

[agent.ts](agent.ts) creates the headers and prevents redirects.

## How it connects

[Provider checks](../../../models/main/src/admission/providers/README.md) supply a
signed command and reservation. [Protocol](../../../protocol/models/verification/README.md)
supplies the fixed request and timeout. Agent Gateway checks the attempt before dispatch.

### Business logic

- An attempt with missing credentials is rejected before it is sent.
- Each reservation covers one attempt, and redirects are not followed.
- If the attempt fails, the caller handles recovery.

## How to run or test it

Run `nice -n 10 npx vitest run libs/agents/verification/test` at the repository root.
