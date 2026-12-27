# Test installation for organisation settings

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Tool request fixtures](../README.md) › Test installation for organisation settings

**Checking organisation tool settings**

Start the test services → **Create an organisation with three roles** → Check settings and spending

Tool settings depend on who is asking, so their tests need a realistic organisation. This
test installation supplies an owner, an administrator and a member whose roles can change
during a test. Each case gets fresh databases, events and permissions, while the permission
service itself starts once for the whole suite.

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

Tool administration, browser and spending tests send requests through this installation and
compare the replies with separately recorded expectations, so a mismatch may reveal a wrong
setting, permission or budget result.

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
