# Shared assistants

An administrator can give a group an assistant and choose which models and tools
it may use. The owning group and the group paying for the work can be different.

## What it is responsible for

Check the administrator, group, payer and grants before saving the creation.
A repeated command with the same actor and settings returns the original result.
A changed request with the same identifier fails.

## Main files

- [commands.ts](commands.ts) checks the request and records `assistant.created`.

## How it connects

[Server](../../../../apps/server/src/assistants/routes.ts) handles the browser session.
The command runs in Server and uses [People](../../../people/README.md) and
[Authz](../../../authz/README.md) to check access. [Event Store](../../../event-store/README.md)
saves the result in the silo. The [Ops worker](../../../../apps/ops/src/worker.ts)
runs the [computer reactions](../../../computers/src/lifecycle/README.md) after the save.

## How to run or test it

The [shared assistant tests](../../../../apps/server/test/shared-assistant.test.ts)
exercise conflicting requests and access changes.

```sh
nice -n 10 npx vitest run apps/server/test/shared-assistant.test.ts
```
