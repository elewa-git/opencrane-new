# Computer bridge replay

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Computer bridge replay

**Chatting with an assistant**

Send a message → **Reconnect to the Computer** → Receive one reply

The connection between Server and an assistant's Computer can drop while a message is
waiting. These helpers recreate that interruption and record what arrives after
reconnecting. A failure could mean that the assistant read a message twice, missed it or
received the wrong text or model.

## What it is responsible for

Keep the expected messages and the counters for recovery queries in the
test suite. The real Server bridge still decides which work is due.

## Main files

[Connection credentials](connection/README.md) let tests open a bridge with a local issuer.
[Recovery](recovery/README.md) reconnects to the same Computer after an interruption.
[Replay checks](replay.ts) validate the model and text sent to the driver.
[Report fields](replay.types.ts) identify the saved turn and its position in the journal.
They also record how often Server looks for pending work in PostgreSQL.

[An older journal](legacy-journal.ts) numbers reports across two conversations.
[Credential expiry](expiry.ts) keeps a message pending when the first socket
closes. The [delivery checks](credential-checks.ts) require the replacement
connection to deliver that message exactly once.

## How it connects

Bridge tests use these records to check replies and saved reports, while the real Server
bridge still decides which work is due.

[Bridge replay tests](../../conversations/bridge/replay/README.md) use these helpers to
check the assistant replies and the saved conversation reports. The
[Computer channel](../../../../computer/test/support/bridge/README.md)
owns the test listener and journal.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/replay
```
