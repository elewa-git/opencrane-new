# Private tool accounts

Run a local tool provider for tests that check account ownership.

## What it is responsible for

Start the provider with one permitted account and one refused account.
Wait until its tool list is available. Forward each request to the provider
and remove the private account file after shutdown.

## Main files

[The account pair](credential-demo.types.ts) specifies which credential
the [test process](credential-demo.ts) must accept.

## How it connects

The [personal key fixture](../personal-key.ts) calls the
[demo provider](../../../../../../tests/fixtures/demo-mcp/README.md)
over HTTP so the authentication check crosses the same process boundary
as a real tool request.

## How to run or test it

With the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/credentials
```
