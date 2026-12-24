# Routine sender fixtures

Follow one scheduled run from admission to the private thread on a Computer.

## What it is responsible for

Keep the saved instructions and the native turn distinct. The tests can
request another thread to check which turn may still use the original one.

## Main files

[Sender identity](sender-identity.ts) supplies the run, chat, message and turn
identifiers. Each test updates the selected thread after preparation.

## How it connects

The [sender tests](../../routine-sender.test.ts) pass these values to the
[Server sender](../../../src/routine-sender.ts) and the Computer bridge.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run apps/server/test/routine-sender.test.ts --maxWorkers=1`.
