# Provider admission

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Models and spending](../../../../README.md) › [Models](../../../README.md) › [Model and tool access](../../README.md) › [Model admission](../README.md) › Provider admission

**Setting up an AI provider**

Prepare the connection check route → **Check the connection before a paid call** → Continue or refuse

An organisation's chosen provider must be ready before assistants start making paid calls
through it. This folder builds the gateway routes for connection checks and checks the
connection again before each paid call.

## What it is responsible for

This folder contains only [decision-provider.ts](decision-provider.ts) and
[provider-gateway.ts](provider-gateway.ts).

[Provider verification](../../../../providers/verification/README.md) owns the connection check
routes and their permission handling. It also runs the test and saves the result.

[Provider lifecycle changes](../../../../providers/changes/README.md) checks open work and unsettled
spending before it turns on managed calls.
[Provider draining and turn admission](../../../../providers/turns/README.md) pauses new work,
finds the payer and provider choice for a turn and keeps a queued turn with its original payer.

## Main files

- [decision-provider.ts](decision-provider.ts) checks the connection again before a call.
- [provider-gateway.ts](provider-gateway.ts) builds the routes for signed connection checks.

These related files belong to Provider verification.

- [provider-routes.ts](../../../../providers/verification/src/provider-routes.ts) checks signed requests to test a connection.
- [provider-permission.ts](../../../../providers/verification/src/provider-permission.ts) matches the signed command and spending permit to the gateway request.
- [provider-verification.ts](../../../../providers/verification/src/provider-verification.ts) tests whether the connection and model work.
  [Verification types](../../../../providers/verification/src/provider-verification.types.ts) distinguish a skipped test from an unsent or paid attempt.
  The [verification agent](../../../../../agents/verification/README.md) sends the paid request.
  Both use the [same contract](../../../../../protocol/models/verification/README.md).

## How it connects

Administrators test a connection through Provider verification. The decision service uses
`decision-provider.ts` before each paid call.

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
from the repository root. This switch-on test belongs to Server.

The [providers suite](../../../../../../tests/integration/models/providers/README.md) and
[provider turns suite](../../../../../../tests/integration/models/provider-turns/README.md)
cover provider route and admission checks.
The [provider change tests](../../../../providers/changes/test/provider-change.test.ts) live with
Provider lifecycle changes.
