# Signed service commands

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway connections](../README.md) › Signed service commands

**Accepting signed commands from Server**

Receive a signed command → **Send it to the right check** → Carry out the permitted action

Raising a spending limit or starting a child assistant needs proof that the request is
genuine. This private entrance accepts those signed requests from Server. Permission
requests, tool calls and recovery traffic use separate connections.

## What it is responsible for

Accept budget changes, provider verification, personal plans and child starts.
Keep permission requests, tool calls and recovery traffic on separate sockets.

## Main files

[The listener](listener.ts) opens the port using the shared
[shutdown logic](../private-http.ts). It accepts
[four operations](../../../../libs/models/decisions/commands/src/decision-operations.types.ts).
The launcher supplies a spending operation bound to the active writer.
The listener never chooses a writer or receives its database session.
Tests supply the
[Budget client](budget.ts) to send a signed limit change over mutual TLS.
With a namespace the client checks the exact Service name on the writer's
certificate. A connection failure returns a refusal without calling the writer locally.

[The shared request](budget-request.ts) checks the Budget address and starts
one bounded request. The spending client and [usage client](../usage/README.md)
each supply their own certificate and verify the matching writer. Only a
signed spending change carries a bearer header.

## How it connects

Server sends the command, and Models directs it to the code that checks the signature and
current access before acting.

The [launcher](../../../../infra/dev-stack/private-services.ts) supplies these
operations after Budget takes its lease. [Models](../../../../libs/models/gateway/service-commands/src/gateway-commands.ts)
routes each command to the code that verifies the signed request and checks current access.
Only the [verification agent](../../../../libs/agents/verification/README.md) sends a paid test.

### Business logic

- The entrance accepts budget changes, provider verification, personal plans and child
  starts.
- The budget client used in tests reports a failed connection as a refusal and does not make
  the change locally.
- Only the verification agent may send a paid test.

<details>
<summary>Technical details</summary>

Server needs a private route for actions that require a signed command.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/commands.test.ts apps/budget/test/usage` with
the [Budget test services](../../../budget/test/README.md).
Use the [gateway settings](../../README.robot.md#signed-service-commands) and run
`nice -n 10 npx vitest run tests/integration/models/decision-commands/test/decision-internal.test.ts` with
the [Models test services](../../../../libs/models/main/README.robot.md#run-and-test).
