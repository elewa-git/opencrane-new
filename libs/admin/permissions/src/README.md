# Permission operations

Handle organisation settings after identifying the current member.

## What it is responsible for

Check admin access, present current grants and delegate changes to their owners.

## Main files

- [Model routes](models/access-routes.ts) supply all ten operations to Requests.
- [Model grants](models/README.md) check and save model access.
- [Tool grants](integrations/README.md) use the registered tool catalogue.
- [Web settings](egress/README.md) apply the allowed domains.

## How it connects

[Requests](../../requests/README.md) checks the browser session.
[Server](../../../../apps/server/src/server.ts) provides the installation's services.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
