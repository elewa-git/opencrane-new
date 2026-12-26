# Gateway reports to Budget

Check which provider reports may leave Agent Gateway and which writer can receive them.

## What it is responsible for

Prove that malformed reports, prices, invalid ports and other service roles fail
before opening a socket. Only the installation's Budget listener may see a report.

## Main files

[The client tests](usage.test.ts) count connections to temporary listeners.
They accept one report on the correct host and port. A plain HTTP listener
receives no request, even when it could send a matching receipt.

## How it connects

[The usage client](../../src/commands/usage.ts) checks the issuer and the exact
service name. [The test resolver](../../../../infra/dev-stack/test/service-name.ts)
sends traffic to loopback while keeping TLS verification active. The
[Budget tests](../../../budget/test/usage/README.md) cover the leased writer.

## How to run or test it

Run `nice -n 10 npx vitest run apps/agent-gateway/test/commands` from the root.
Allow local TCP listeners and install OpenSSL. No database or broker is needed.
