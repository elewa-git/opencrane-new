# Database capacity during model and tool calls

Check that one slow provider cannot occupy all the connections needed by chat.

## What it is responsible for

Keep one database session busy with a personal credential while a budget writer
is running. Check that another account can still work and the tool catalogue
can still confirm the current Memory policy.

## Main files

- [Account locks](models-personal-capacity.test.ts) exercise chat reads, an unrelated account
  and a short OAuth renewal. The renewal check removes the Server type annotations
  before checking which pool it supplies.
- [Personal dispatch](personal-dispatch.test.ts) limits the launcher's database
  and budget inputs and the operations available to a personal tool call.
- [Catalogue checks](models-catalogue-capacity.test.ts) hold the spare connection while the
  catalogue watcher verifies a revision.

## How it connects

The tests read the configuration from the [model service](../../../src/models-main.ts)
and [Server](../../../src/main.ts). They run those expressions against temporary PostgreSQL
databases. The catalogue test replays the Memory policy from NATS before taking the lock.

## How to run or test it

With the [Server test services](../../README.md) ready, run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/capacity
```
