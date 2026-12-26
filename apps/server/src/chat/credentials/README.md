# Turn credentials

Give the Computer short-lived access to run the turn it has just reported.

## What it is responsible for

Check that the member may still use the assistant. When the turn needs
personal Memory, prepare the initial input and recheck the loaded facts
before handing it over. A renewal keeps the existing input.

## Main files

[Release](turn-credentials.ts) checks access before and after signing.
[Reply types](turn-credentials.types.ts) describe the token or refusal
returned with the sequence number of the Computer report.

## How it connects

The [chat bridge](../bridge.ts) receives reports and sends the reply.
[Conversations](../../../../../libs/conversations/main/README.md) checks
the turn context and prepares the initial reply. The bridge sends a
refusal when access has changed.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/reports/bridge-credentials.test.ts
```
