# Database capacity during model and tool calls

Check that one slow provider cannot occupy all the connections needed by chat.

## What it is responsible for

Keep one database session busy with a personal credential while a budget writer
is running. Check that another account can still work and the tool catalogue
can still confirm the current Memory policy.

## Main files

- [Account locks](models-personal-capacity.test.ts) exercise chat reads, an unrelated account
  and a short OAuth renewal. They check the profile lock, database pool and
  four event store properties that renewal receives at startup. General
  queries and the budget writer stay outside personal dispatch. The test also
  intercepts the private launcher before it opens a listener and checks that
  Server gets only the start operation, even with a credential store configured.
  Chat supplies the ordinary database to renewal without passing in a store of credentials.
- [Catalogue checks](models-catalogue-capacity.test.ts) hold the spare connection while the
  catalogue watcher verifies a revision.

## How it connects

The tests read the configuration from the [model service](../../../src/models-main.ts)
and [Server](../../../src/main.ts). They use a real event store in local NATS
and temporary PostgreSQL databases. The catalogue test replays the Memory policy from NATS before
taking the lock. [Gateway tests](../../../../agent-gateway/test/credentials/README.md)
check the operations available to dispatch before and after renewal.

## How to run or test it

With the [Server test services](../../README.md) ready, run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/capacity
```
