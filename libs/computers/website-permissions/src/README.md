# Send a website permission reference

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Website permission connections](../README.md) › Send a website permission reference

**Checking website permission connections**

Check connection settings → **Send change reference** → Match the answer

Before a website list change is saved in the Admin API tests, one service must ask another
whether the administrator still has access. The code here supplies the client that sends the
question and the handler that receives it. Both services prove who they are with
certificates, so an answer from the wrong service is not accepted.

## What it is responsible for

Require mutual TLS and the chosen peer's certificate. Accept only one website
operation and an answer tied to the same caller and command. Cancel a pending
check when the caller leaves.

## Main files

[roles.ts](roles.ts) names each service and the certificate roles it accepts.
[settings.ts](settings.ts) checks the issuer, role, address and key before any request.
It applies the same checks to each read-only test mount.
[configuration.ts](configuration.ts) checks the installation and listener settings.
The app opens the socket. Closing the listener cancels pending checks.
[transport.ts](transport.ts) offers a client and a request handler.
[transport.types.ts](transport.types.ts) describes each service's own key
and certificate and the public certificate of its peer.

## How it connects

The [test setup](../../../../infra/dev-stack/test/website-permission.ts)
runs these checks with the Gateway and Approver operations. The
[website contract](../../../protocol/computers/destinations/README.md)
defines what each peer may send.

### Business logic

- The app that uses this code opens the listening socket, and closing that listener cancels
  any pending checks.
- An answer must match both the caller and the command in the original request.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
