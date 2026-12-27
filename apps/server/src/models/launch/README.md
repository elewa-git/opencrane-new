# Private model service settings

Read the routes the private service launcher will use for model and Memory requests.

## What it is responsible for

Keep personal ChatGPT sign-in separate from organisation billing. Require
the configured provider directory for managed calls. Reject a partial
Memory destination before starting the services.

## Main files

- [Model routes](models-route.ts) select managed calls or a legacy key file.
  Personal account linking uses the [same installation setting](../../runtime/provider-mode.ts)
  as chat to decide when to require its dedicated grant directory.
- [Memory route](models-memory.ts) checks the destination and generation together.
- [Personal MCP dispatch](personal-dispatch.ts) gives the broker one credential reader
  and a profile lock from the separate database pool. Startup receives the
  bound lock and the silo event store. Only Budget keeps the writer.
  The settings reader and renewal callback cannot return a key to the broker.
- [Service types](models-main.types.ts) describe the Gateway, Budget and Approver
  services that the launcher supplies. Gateway starts the private relays
  under the current budget lease. The launcher binds spending commands
  to the locked session separately from Approver. Budget checks that session
  between reading local usage, changing month and expiring reservations.

## How it connects

The [private launcher](../../models-main.ts) uses these settings to start the
services provided by the [development stack](../../../../../infra/dev-stack/private-services.ts).
The [Server reference](../../../README.robot.md) lists the settings and limits.
The route checks do not send model or tool requests.

## How to run or test it

Run the route checks from the repository root. The key file check compares
paths without reading credentials.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/startup/model-key-location.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/models-memory.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/capacity
```
