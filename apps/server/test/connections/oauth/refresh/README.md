# Personal OAuth refresh

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Connection tests](../../README.md) › [OAuth consent and delivery](../README.md) › Personal OAuth refresh

**Connecting a personal account**

Find an expired token → **Renew permitted access** → Continue the tool call

Access to a connected account can expire while a member still needs it. These tests check
that renewal happens only while the member has access, and that they can give new consent if
the provider refuses. A failure could renew access for someone who has lost it, or overwrite
another profile's credentials when the member switches account during a renewal.

## What it is responsible for

Refresh the active account only while the member still has access. Allow new consent
when the provider refuses to refresh. Keep another profile’s credentials intact if the
member changes account while a provider request is in flight.

## Main files

[Refresh checks](personal-oauth-refresh.test.ts) exercise expiry, reconnect and competing
updates. They run renewal with the same event operations and clock as the
two service launchers. They check that renewal takes only the required
credential operations and profile lock, and frees the database connection
before the provider replies.

## How it connects

A local provider and backing services let maintainers compare the saved profile with the
account offered to tools.

The [personal OAuth fixture](../../../support/connections/personal-oauth.ts) runs a local
provider and starts the backing services. The tests compare the saved profile with the
account offered by [the tool routes](../../../../src/integrations/README.md).

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/oauth/refresh
```
