# Test a private key check

Use disposable identities to check both ends of a Gateway connection.

## What it is responsible for

Confirm that foreign clients, a swapped role and an untrusted server cannot
reach the verifier. A rejected check must never cause a second send.

## Main files

[Verification tests](verification.test.ts) start the TLS listener on a private test port.

## How it connects

The [test issuer](../../../../infra/dev-stack/key-check-certificates.ts) creates
a new installation for each case. The [Gateway listener](../../src/credentials/README.md)
and the Server client use the same files as a local installation.

## How to run or test it

Install OpenSSL and run this command from the repository root.

```sh
nice -n 10 npx vitest run apps/agent-gateway/test/credentials
```
