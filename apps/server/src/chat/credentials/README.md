# Turn credentials

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Turn credentials

**Giving an assistant short-lived access**

Computer reports a turn → **Grant short-lived access** → Assistant works on the reply

An assistant's computer needs permission to work on a member's request. This step gives it
short-lived access for the turn it has just reported, once the member's own access has been
confirmed.

## What it is responsible for

Check that the member may still use the assistant. When the turn needs
personal Memory, prepare the initial input and recheck the loaded facts
before handing it over. A renewal keeps the existing input.

## Main files

[Release](turn-credentials.ts) checks access before and after signing.
[Reply types](turn-credentials.types.ts) describe the token or refusal
returned with the sequence number of the Computer report.

## How it connects

The chat connection receives the computer's report and sends back either the access or a
refusal.

The [chat bridge](../bridge.ts) receives reports and sends the reply.
[Conversations](../../../../../libs/conversations/main/README.md) checks
the turn context and prepares the initial reply. The bridge sends a
refusal when access has changed.

### Business logic

- Access is checked before and after the credential is signed.
- When personal Memory is needed, the loaded facts are checked again before they are handed
  over.
- Renewing access keeps the original input, and changed access leads to a refusal.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/reports/bridge-credentials.test.ts
```
