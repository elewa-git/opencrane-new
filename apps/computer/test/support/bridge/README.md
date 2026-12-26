# Computer channels for integration tests

Connect a test driver to the real Computer bridge and report journal.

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

The [shared Computer fixtures](../../../../../tests/fixtures/computer/src/README.md)
own the local HTTP server and WebSocket client. Only this Computer test helper
imports [the Computer channel](../../../src/bridge/channel.ts). Server tests
supply their own storage and permission checks.

## How to run or test it

From the repository root, with the test NATS binary installed, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/access/bridge-file-access.test.ts`.
