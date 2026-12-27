# Provider admission

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Models and spending](../../../../README.md) › [Models](../../../README.md) › [Model and tool access](../../README.md) › [Model admission](../README.md) › Provider admission

**Setting up an AI provider**

Receive a connection test or paid call → **Check the request and connection** → Return the result or refuse

An organisation's chosen provider must be ready before assistants start making paid calls
through it. This step checks signed provider requests, tests the connection and checks it
again before each paid call.

## What it is responsible for

Check each signed request and build the gateway request for a connection test.
Check the connection again before a paid call.

[Provider lifecycle changes](../../../../providers/changes/README.md) turns on managed calls.
[Provider draining and turn admission](../../../../providers/turns/README.md) pauses new work
and keeps a queued turn with its original payer.

## Main files

- [provider-routes.ts](provider-routes.ts) checks signed requests to test a connection.
- [provider-permission.ts](provider-permission.ts) matches the signed command and spending permit to the gateway request.
- [provider-gateway.ts](provider-gateway.ts) builds the routes for signed connection checks.
- [provider-verification.ts](provider-verification.ts) tests whether the connection and model work.
  [Verification types](provider-verification.types.ts) distinguish a skipped test from an unsent or paid attempt.
  The [verification agent](../../../../../agents/verification/README.md) sends the paid request.
  Both use the [same contract](../../../../../protocol/models/verification/README.md).
- [Provider draining and turn admission](../../../../providers/turns/README.md) pauses new work before switch-on.
  It also finds the payer and provider choice for a turn.
- [Provider lifecycle changes](../../../../providers/changes/README.md) checks open work and unsettled spending.
- [decision-provider.ts](decision-provider.ts) checks the connection again before a call.

## How it connects

Administrators test a connection through the provider routes, and the decision service uses
these checks before each paid call.

The [provider routes](../../../../../../apps/server/src/providers/routes.ts) handle
the admin's switch-on request, and [provider lifecycle changes](../../../../providers/changes/README.md)
checks whether it can go ahead.
[Conversations](../../../../../conversations/admission/main/src/admission.ts)
uses the saved provider choice from [turn admission](../../../../providers/turns/README.md) to prepare
each turn. The [decision service](../../decision.ts) checks the call before using
a provider key from [Secrets](../../../../../secrets/README.md).

See the [detailed guide](README.robot.md) for provider readiness, draining and activation.

### Business logic

```mermaid
flowchart TD
  decision{"Does the connection pass the check before a call?"} -->|Yes| yesPath["Continue the call checks"]
  decision -->|No| noPath["Refuse the call"]
```

- [Turn admission](../../../../providers/turns/README.md) pauses new work before managed calls are
  switched on and keeps a queued turn with its original payer.
- [Provider lifecycle changes](../../../../providers/changes/README.md) refuses the switch-on while
  earlier spending is unsettled.
- The connection is checked again before each call, even if it passed an earlier test.

## How to run or test it

Start the [Models test services](../../../README.robot.md#run-and-test) and run
`nice -n 10 npx vitest run apps/server/test/models/access/provider-switch-on.test.ts`
from the repository root.
