# Computer channels for integration tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer test helpers](../README.md) › Computer channels for integration tests

**Testing the link between Server and a Computer**

Attach the Computer's test driver → **Open the first local connection** → Replace or close the connection

Server and the Computer need to stay in step when a connection is replaced or the Computer
stops. This helper joins a test driver to the real bridge and its report journal, so tests
can observe both sides. A failure in those tests could mean lost reports, a repeated
delivery or access that outlived its connection.

## What it is responsible for

Keep one loopback listener across channel replacements. Each test chooses its
driver and journal, closes the current channel before restoring it and closes
the listener when the case finishes.

## Main files

[Channel setup](channel.ts) attaches the Computer driver before the first
connection. It can reuse a server when the test needs to observe an upgrade.

[Local proxy](local-proxy.ts) binds one control socket to an ephemeral gateway proxy
for checking grant and catalogue removal.

[Journal recovery](recovery.ts) checks pending reports after the Computer stops and
replays them to Server without issuing another grant.

[Initial Memory delivery](initial-memory.ts) records each checked input for one
restricted turn so Server can verify it was delivered once.

## How it connects

Server tests supply their own storage and permission checks, then use the connected Computer
to see how reports and access behave.

The [shared Computer fixtures](../../../../../tests/fixtures/computer/src/README.md)
own the local HTTP server and WebSocket client. Only this Computer test helper
imports [the Computer channel](../../../src/bridge/channel.ts). Server tests
supply their own storage and permission checks.

### Business logic

- Pending reports are replayed to Server without issuing another grant.
- The current channel closes before a test restores it.

## How to run or test it

From the repository root, with the test NATS binary installed, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/access/bridge-file-access.test.ts`.
