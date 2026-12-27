# Send a website permission reference

The Admin API tests use this transport for the two private website connections.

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

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
