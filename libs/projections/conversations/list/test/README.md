# Conversation list checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Conversation projections](../../README.md) › [Conversation list reader](../README.md) › Conversation list checks

**Finding a conversation**

Prepare sample chats → **Check the list revision** → Trust the next page

A change in a chat that a member cannot see should leave their own page usable. These tests
check that promise and confirm that damaged records are refused. A failure could mean that a
page expires without reason or that invalid data reaches the list.

## What it is responsible for

Check the saved revision format and where the reader refuses invalid data.

## Main files

[List tests](conversation-list.test.ts) load active joins and archive choices.
They damage a copy of the creation or preferences to check when the reader
rejects it. They also check the response to a missing generation.

## How it connects

Developers run the tests with a fresh PostgreSQL database and a local event server. The
cases include active joins, archive choices, damaged records and a missing table generation.

The [PostgreSQL fixture](../../../database/test/database.ts) creates a fresh database.
The [runner](../../../main/src/runner.ts) prepares tables with a local NATS server.

<details>
<summary>Technical details</summary>

A change to a hidden conversation must leave the member's page usable.

</details>

## How to run or test it

Follow the [reader instructions](../README.md#how-to-run-or-test-it).
