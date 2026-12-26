# Tool registration and publication

Follow a remote tool server from registration to the point where Agent Gateway
can use a reviewed configuration.

## What it is responsible for

Check the administrator’s current permission on each request. A saved review
must refer to the tools that were displayed. Publishing those tools still
leaves access grants to the administrator.

## Main files

- [The organisation register](../../../integrations.test.ts) checks the list of
  registered servers and Computers after replay and after a change of membership.
- [Registration](registration.test.ts) checks duplicate requests, discovery that
  needs a sign-in and tool descriptions returned by a local HTTPS server.
- [Reviews](tool-review.test.ts) check tool definitions, costs and account choices.
- [Publication](publication.test.ts) checks saved requests and the configuration
  delivered to Agent Gateway, including two changes made at the same time.
- [Audit](audit.test.ts) checks who may see an entry and what stays out of logs.

## How it connects

The [test installation](../../../support/tools/administration/README.md)
starts [Server](../../../../src/integrations/README.md) with real permissions,
events and projections. The [browser check](../browser/README.md) follows the
same settings through the Web application.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/integrations.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/administration
```
