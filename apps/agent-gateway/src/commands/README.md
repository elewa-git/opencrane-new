# Signed service commands

Server needs a private route for actions that require a signed command.

## What it is responsible for

Accept budget changes, provider verification, personal plans and child starts.
Keep permission requests, tool calls and recovery traffic on separate sockets.

## Main files

[The listener](listener.ts) opens the port using the shared
[shutdown logic](../private-http.ts). It accepts
[four operations](../../../../libs/models/main/src/admission/decision-operations.types.ts).
The launcher supplies a spending operation bound to the active writer.
The listener never chooses a writer or receives its database session.
Tests supply the
[Budget client](budget.ts) to send a signed limit change over mutual TLS.
With a namespace the client checks the exact Service name on the writer's
certificate. A connection failure returns a refusal without calling the writer locally.

[The usage reader](usage-reader.ts) supplies the child's file path.
It keeps one read position for polling and the last read after the child
stops. The installed reporter sends provider evidence to the local writer.

[The usage client](usage.ts) reports provider counts or a failure over
a separate connection. Only [isolated tests](../../../budget/test/usage/README.md)
use this client. It never receives a signed spending change.

[The shared request](budget-request.ts) checks the Budget address and starts
one bounded request. Each client supplies its own certificate and verifies the
matching writer. Only a signed spending change carries a bearer header.

## How it connects

The [launcher](../../../../infra/dev-stack/private-services.ts) supplies these
operations after Budget takes its lease. [Models](../../../../libs/models/main/src/admission/gateway-commands.ts)
routes each command to the code that verifies the signed request and checks current access.
Only the [verification agent](../../../../libs/agents/verification/README.md) sends a paid test.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/commands.test.ts apps/budget/test/usage` with
the [Budget test services](../../../budget/test/README.md).
Use the [gateway settings](../../README.robot.md#signed-service-commands) and run
`nice -n 10 npx vitest run libs/models/main/test/decision-internal.test.ts` with
the [Models test services](../../../../libs/models/main/README.robot.md#run-and-test).
