# Private tool accounts

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Connection fixtures](../README.md) › Private tool accounts

**Connecting a private account**

Start a local tool provider → **Try a permitted and a refused account** → Shut down and remove the account file

A private tool should accept only the account that has permission to use it. This helper
runs a small tool provider with one permitted account and one refused account. A failure
could mean that the wrong account was accepted, or that requests were sent to a provider
that had stopped early or belonged to another test worker.

## What it is responsible for

Start the provider with one permitted account and one refused account.
Let the child bind a local port before telling the parent which port it owns.
Forward each request to that provider and remove the private account file after
shutdown.

## Main files

[The account pair](credential-demo.types.ts) specifies which credential
the [test process](credential-demo.ts) must accept. The
[startup tests](credential-demo.test.ts) keep another worker’s port occupied and
check that an early exit prevents any request.

## How it connects

The personal key tests call this provider as a separate running program, so the account
check crosses the same kind of boundary as a real tool request.

The [personal key fixture](../personal-key.ts) calls the
[demo provider](../../../../../../tests/fixtures/demo-mcp/README.md)
over HTTP so the authentication check crosses the same process boundary
as a real tool request. Only the child sends its port over the private process
channel. The parent checks the message before it forwards a request.

## How to run or test it

With the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/support/connections/demo
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/credentials
```
