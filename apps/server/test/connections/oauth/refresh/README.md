# Personal OAuth refresh

Check whether a tool may keep using the member’s account when a token expires.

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

The [personal OAuth fixture](../../../support/connections/personal-oauth.ts) runs a local
provider and starts the backing services. The tests compare the saved profile with the
account offered by [the tool routes](../../../../src/integrations/README.md).

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/oauth/refresh
```
