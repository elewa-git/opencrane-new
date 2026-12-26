# Saving a fact for an assistant

Save a new fact only while the assistant still has permission to act for this turn.

## What it is responsible for

Check the Recall proof and the original permissions. Check access again
after the command finishes and withhold the receipt if permission ended.

## Main files

[Remember](remember.ts) calls the save command and checks the receipt.

## How it connects

[Server](../../../../../apps/server/src/memory/README.md) validates the
request from the Gateway. [Agent evidence](../../../agent-evidence/README.md)
matches the facts and the original turn. The [save command](../commands.ts)
uses the same event store and recovery file as a member’s save.

## How to run or test it

Run the [Remember checks](../../../../../apps/server/test/memory/tools/remember-backend-delivery.test.ts)
with the [Server test services](../../../../../apps/server/README.md#how-to-run-or-test-it).
