# Test installation for organisation settings

Give Server a working organisation with an owner, an administrator and a
member. Each test can change their roles and rebuild its own saved records.

## What it is responsible for

Start OpenFGA once per suite. Give every case fresh PostgreSQL databases,
a NATS event store, a permission store and a budget writer. Stop the services
and remove the temporary signing key after each case.

## Main files

- [Installation](installation.ts) connects Server to the test services and
  signs requests for the selected member.
- [Catalogue](catalogue.ts) saves the tool descriptions used in a review and
  reads back the revisions that the administrator must confirm.
- [Examples](examples.ts) record the expected settings and replies independently
  of the implementation.

## How it connects

The [tool administration checks](../../../tools/integrations/administration/README.md),
[browser journey](../../../tools/integrations/browser/README.md) and
[spending checks](../../../budgets/administration/README.md) use these services.
The [catalogue examples](../catalogue-examples.ts) supply known servers for
the tests to inspect.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/administration
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/administration
```
