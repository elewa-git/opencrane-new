# Approval messages

Check a saved account reference on one private connection.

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

Use the same [reference schema](../../verification/src/check.ts) as the
submission service. Only Gateway receives the unsaved key.

## How to run or test it

Run the [protocol checks](../test/README.md) with local sockets available.
