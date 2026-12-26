# Administration of spending limits and unsettled calls

Exercise the requests that owners and administrators make to inspect costs,
change a limit and resolve a call whose final charge is uncertain.

## What it is responsible for

A change must still be authorised when the history finishes loading. Replaying
the budget must preserve the original outcome, including when the browser
never received the reply.

## Main files

- [Spending](spending.test.ts) checks who may change a limit, which payer is
  charged and how the caller recovers the original receipt.
- [Unsettled calls](effects.test.ts) checks the list and detail pages and
  whether the caller can settle or release a hold that is still current.

## How it connects

The [test installation](../../support/tools/administration/README.md)
gives each case an isolated budget writer. The
[spending fixtures](../../support/budgets/README.md) exercise the same
signed commands that the administrator sends through Server.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/administration
```
