# Odoo reader tests

These tests cover what the server advertises and what it can actually do
with a draft order.

## What it is responsible for

Check the request and reply formats, including what the reader does when it
cannot return a complete draft order. Keep proposed tool descriptions separate
from evidence that the server can perform an action.

## Main files

- [adapter.test.ts](adapter.test.ts) checks the tool interface.
- [read.test.ts](read.test.ts) checks the draft order read.
- [fixture.test.ts](fixture.test.ts) checks the Odoo example data.

## How it connects

The [reader](../src/README.md) handles the real Odoo request. The
[package guide](../README.md) explains how a caller supplies an account and
which operations the prototype supports.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/odoo-mcp/test
```

The live fixture test runs only with `ODOO_FIXTURE_TEST=1` and the
[local Odoo setup](../../../infra/odoo/README.md). The default tests use
simulated replies.
