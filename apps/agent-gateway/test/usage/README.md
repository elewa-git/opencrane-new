# Gateway reports to Budget

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway tests](../README.md) › Gateway reports to Budget

**Checking where usage reports are sent**

Prepare a usage report → **Try correct and incorrect receivers** → Confirm who received it

A usage report should reach only the Budget service for the same installation. These tests
offer valid and malformed reports to temporary local receivers and count the connections. A
failure could mean that usage details reach the wrong service or that a malformed report
leaves the gateway.

## What it is responsible for

Prove that malformed reports, prices, invalid ports and other service roles fail
before opening a socket. Only the installation's Budget listener may see a report.

## Main files

[The client tests](client.test.ts) count connections to temporary listeners.
They accept one report on the correct host and port. A plain HTTP listener
receives no request, even when it could send a matching receipt.

## How it connects

Maintainers use the results to check the test reporting client, while the Budget tests cover
delivery to the active writer.

[The usage client](../../src/usage/client.ts) checks the issuer and the exact
service name. [The test resolver](../../../../infra/dev-stack/test/service-name.ts)
sends traffic to loopback while keeping TLS verification active. The
[Budget tests](../../../budget/test/usage/README.md) cover the leased writer.

## How to run or test it

Run `nice -n 10 npx vitest run apps/agent-gateway/test/usage` from the root.
Allow local TCP listeners and install OpenSSL. No database or broker is needed.
