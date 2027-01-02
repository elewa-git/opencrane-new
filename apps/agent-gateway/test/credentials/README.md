# Test personal tool credentials

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway tests](../README.md) › Test personal tool credentials

**Checking personal tool keys**

Create disposable identities → **Try valid and refused checks** → Confirm when keys are sent

A personal key must reach only the service it is meant for. These tests use disposable
identities to try foreign clients, swapped roles, revoked access and expired checks. A
failure could mean that a key was exposed, sent twice or made available when storage was
missing.

## What it is responsible for

Confirm that foreign clients, a swapped role and an untrusted server cannot
reach the verifier. A rejected check must never cause a second send.
Check what the private dispatch service receives when storage is available.

## Main files

[Verification tests](verification.test.ts) start the TLS listener on a private test port.
[Identity tests](bearer-identity.test.ts) refuse a revoked grant before sending
a key. They hold a connection open and check both expiry limits during the
TLS handshake. They also check the exact MCP request, reply size and returned subject.

[Personal dispatch](personal-dispatch.test.ts) checks the database and budget
inputs and the operations exposed before and after renewal. The test intercepts
the tool listener to check the reader on two separate leases. Missing storage
must leave dispatch disabled even if a caller supplies its own reader.

## How it connects

Maintainers use the results to check both the private identity check and the reader supplied
for later tool calls, using synthetic credentials and local services.

The [test issuer](../../../../infra/dev-stack/key-check-certificates.ts) creates
a new installation for each case. The [Gateway listener](../../src/credentials/README.md)
and the Server client use the same files as a local installation.
Dispatch uses a synthetic credential reader and the Models test installation.
It needs local NATS, PostgreSQL and OpenFGA fixtures.

## How to run or test it

Install OpenSSL and run this command from the repository root.

```sh
nice -n 10 npx vitest run apps/agent-gateway/test/credentials
```
