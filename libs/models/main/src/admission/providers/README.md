# Provider admission

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Models and spending](../../../../README.md) › [Models](../../../README.md) › [Model and tool access](../../README.md) › [Model admission](../README.md) › Provider admission

**Setting up an AI provider**

Test the connection → **Settle work and switch on** → Check each paid call

An organisation's chosen provider must be ready before assistants start making paid calls
through it. This step tests the connection, manages the switch to managed calls and finds
the right payer for each turn.

## What it is responsible for

Keep a queued turn with its original payer. Pause new work before switching on
managed calls. Refuse the change while earlier spending remains unsettled.

## Main files

- [provider-routes.ts](provider-routes.ts) checks signed requests to test a connection.
- [provider-permission.ts](provider-permission.ts) matches the signed command and spending permit to the gateway request.
- [provider-gateway.ts](provider-gateway.ts) builds the routes for signed connection checks.
- [provider-verification.ts](provider-verification.ts) tests whether the connection and model work.
  [Verification types](provider-verification.types.ts) distinguish a skipped test from an unsent or paid attempt.
  The [verification agent](../../../../../agents/verification/README.md) sends the paid request.
  Both use the [same contract](../../../../../protocol/models/verification/README.md).
- [provider-drain.ts](../../../../providers/turns/src/provider-drain.ts) pauses new work before switch-on.
- [provider-switch-on.ts](../../../../providers/changes/src/provider-switch-on.ts) checks open work and unsettled spending.
- [provider-turns.ts](../../../../providers/turns/src/provider-turns.ts) finds the payer and provider choice for a turn.
- [decision-provider.ts](decision-provider.ts) checks the connection again before a call.

## How it connects

Administrators start the switch-on through the provider routes, and Conversations uses the
saved provider choice to prepare each turn.

The [provider routes](../../../../../../apps/server/src/providers/routes.ts) handle
the admin's switch-on request.
[Conversations](../../../../../conversations/admission/main/src/admission.ts)
uses the saved [provider choices](../../../../providers/README.md) to prepare
each turn. The [decision service](../../decision.ts) checks the call before using
a provider key from [Secrets](../../../../../secrets/README.md).

See the [detailed guide](README.robot.md) for provider readiness, draining and activation.

### Business logic

```mermaid
flowchart TD
  decision{"Is all earlier spending settled?"} -->|Yes| yesPath["Continue the switch-on checks"]
  decision -->|No| noPath["Refuse the change"]
```

- New work pauses before managed calls are switched on, and the change is refused while
  earlier spending is unsettled.
- A queued turn keeps its original payer.
- The connection is checked again before each call, even if it passed an earlier test.

## How to run or test it

Start the [Models test services](../../../README.robot.md#run-and-test) and run
`nice -n 10 npx vitest run apps/server/test/models/access/provider-switch-on.test.ts`
from the repository root.
