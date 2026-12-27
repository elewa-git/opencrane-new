# Database capacity during model and tool calls

Check that one slow provider cannot occupy all the connections needed by chat.

## What it is responsible for

Keep one database session busy with a personal credential while a budget writer
is running. Check that another account can still work and the tool catalogue
can still confirm the current Memory policy.

## Main files

- [Account locks](models-personal-capacity.test.ts) exercise chat reads, an unrelated account
  and a short OAuth renewal. They check that the private launcher passes only
  the bound profile lock and event store to dispatch startup. The renewal check
  removes the Server type annotations before checking which pool it supplies.
- [Personal dispatch](personal-dispatch.test.ts) checks the database and budget inputs.
  It verifies that dispatch receives the same restricted reader and lock before
  and after checking for renewal, and that missing storage disables dispatch.
- [Catalogue checks](models-catalogue-capacity.test.ts) hold the spare connection while the
  catalogue watcher verifies a revision.

## How it connects

The tests read the configuration from the [model service](../../../src/models-main.ts)
and [Server](../../../src/main.ts). They run those expressions against temporary PostgreSQL
databases. The [personal dispatch settings](../../../src/models/launch/personal-dispatch.ts)
use a test store with no saved credentials. The catalogue test replays the Memory
policy from NATS before taking the lock.

## How to run or test it

With the [Server test services](../../README.md) ready, run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/capacity
```
