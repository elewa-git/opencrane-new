# Approval messages

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal key approval](../README.md) › Approval messages

**Checking permission for a personal key**

Open a private connection → **Exchange review and confirmation messages** → Let the gateway continue

Gateway and Approver need to agree on a saved account without passing its key between them.
Four fixed messages carry the review and confirmation. Each service checks the other's
certificate, and every exchange has a time limit.

## What it is responsible for

Verify the certificate roles and bound each message and its lifetime.
Leave permission checks to Approver and tool calls to Gateway.

## Main files

[Approval](approval.ts) checks the four message formats. It closes a failed
connection without sending private diagnostics. [Permission types](approval.types.ts)
describe the saved destination, final check and the credentials each peer must present.
[Settings](settings.ts) check the dedicated port and the local key and certificate
before either service opens a connection.
[Certificates](../../../../secrets/certificates/src/service-name.ts) checks
the installation namespace before the client uses the Service name.

## How it connects

Approver uses the messages to give its permission decision, and Gateway uses the answer
before calling the tool.

Use the same [reference schema](../../verification/src/check.ts) as the
submission service. Only Gateway receives the unsaved key.

### Business logic

- Each service must present the certificate expected for its role.
- A failed exchange closes without sending private diagnostic details.

## How to run or test it

Run the [protocol checks](../test/README.md) with local sockets available.
