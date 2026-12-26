# Private tool accounts

Run a local tool provider for tests that check account ownership.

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
