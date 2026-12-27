# Server startup

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server lifetime](../README.md) › Server startup

**Starting Server**

Read the configuration → **Open the public routes** → Accept the first connection

Server must read its settings and open its public routes before anyone can sign in or
connect a browser. These tests run the production entry point as a separate process and
examine its first requests. A failure could mean that missing security settings go
unnoticed, that request secrets reach the logs or that a route receives access to
credentials it should never hold.

## What it is responsible for

Run the production entry point in a child process and check that it keeps request secrets
out of the logs. Exercise the routes separately to check which services they receive and
how they handle a browser connection.

## Main files

- [Node process](main.test.ts) checks joining an organisation against NATS, missing TLS
  settings and redaction of request URLs. A member event for a different silo
  leaves the ownership failure in the operator log and the health reply unchanged.
- [Server requests](server.test.ts) cover health checks, socket replies and log output.
- [Route settings](main-retained-call.test.ts) check that an approval route can ask
  the original Computer whether a call is still waiting. The same startup fixture
  checks that Server gets no credential readers before it selects the routes.
  Each form gets its own operations and availability checks receive no store.
  It also checks the listener defaults, the restore and provider settings, and
  which ownership failures reach the logger.

## How it connects

Server startup gives the public routes and the link to Computers the same chat options. A
separate test process captures Server's output for the sign-in and redaction checks.

[Server startup](../../../src/main.ts) gives the [Computer bridge](../../../src/chat/bridge/README.md)
and the [public routes](../../../src/server.ts) a shared set of chat options. The
[process fixture](../../support/process/README.md) launches a separate Server and captures
its output for the sign-in and redaction checks.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/startup
```
