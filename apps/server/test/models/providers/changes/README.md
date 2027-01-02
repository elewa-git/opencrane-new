# Changing a provider connection

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Model configuration](../../README.md) › [Provider settings](../README.md) › Changing a provider connection

**Changing a provider connection**

Administrator requests a change → **Check permission and competing changes** → Save the accepted connection

An organisation may need to replace a provider key, change its available models or move to
managed calls. These tests check who can make each change and what happens when two people
save at once. A failure could leave an unused key behind, lose the accepted one or start
managed calls before an outstanding payment has been accounted for.

## What it is responsible for

When two changes compete, keep the accepted credential and release any unused
replacement. A change to managed calls must wait for the required checks,
permission and evidence of any outstanding payment.

## Main files

- [Keys](keys.test.ts) tests a lost save reply, two simultaneous saves,
  a demotion and rebuilding the settings and permissions.
- [Switching](switch.test.ts) uses a real reachability check and a paid
  response from a local provider. It then pauses calls, checks settlement
  and repeats the same command after reopening Server.

## How it connects

The provider routes receive signed requests from the test installation, and the saved
command and evidence show whether the switch could proceed.

The [provider routes](../../../../src/providers/README.md) receive signed
requests from the [test installation](../../../support/models/providers/README.md).
OpenFGA checks access. NATS retains the original command and the evidence used
to decide whether the switch can proceed.

## How to run or test it

Use the [Server test services](../../../README.md) and the local Agent Gateway
binary installed by the [tool setup script](../../../../../../spikes/s0-1c-real-model-smoke/scripts/fetch-tools.sh).
Run from the repository root. Each test prepares its own connection and can
also be selected by name.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers/changes
```
