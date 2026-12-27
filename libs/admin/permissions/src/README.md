# Permission operations

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Administration](../../README.md) › [Organisation permissions](../README.md) › Permission operations

**Managing organisation access**

Receive the verified member → **Choose the model, tool or web handler** → Check access and show or save

Knowing who is signed in does not show whether that member may change organisation settings.
The handlers here supply ten operations for model grants, tool grants and allowed web
domains. They make sure admin access is checked, show the current settings and pass each
change to the library responsible for that setting.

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
