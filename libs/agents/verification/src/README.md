# Paid provider checks

A provider must answer a short question before an administrator can rely on a paid test.

## What it is responsible for

Send one reserved attempt to the installed gateway. Reject missing credentials
and leave recovery to the caller.

## Main files

[agent.ts](agent.ts) creates the headers and prevents redirects.

## How it connects

[Provider checks](../../../models/main/src/admission/providers/README.md) supply a
signed command and reservation. [Protocol](../../../protocol/models/verification/README.md)
supplies the fixed request and timeout. Agent Gateway checks the attempt before dispatch.

## How to run or test it

Run `nice -n 10 npx vitest run libs/agents/verification/test` at the repository root.
