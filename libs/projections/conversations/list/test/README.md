# Conversation list checks

A change to a hidden conversation must leave the member's page usable.

## What it is responsible for

Check the saved revision format and where the reader refuses invalid data.

## Main files

[List tests](conversation-list.test.ts) load active joins and archive choices.
They damage a copy of the creation or preferences to check when the reader
rejects it. They also check the response to a missing generation.

## How it connects

The [PostgreSQL fixture](../../../main/test/database.ts) creates a fresh database.
The [runner](../../../main/src/runner.ts) prepares tables with a local NATS server.

## How to run or test it

Follow the [reader instructions](../README.md#how-to-run-or-test-it).
