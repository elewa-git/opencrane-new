# Describing a saved change

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Event definitions](../README.md) › Describing a saved change

**Building catalogue event definitions**

Pair schema with example → **Collect entries in registry** → Check records before writing

Each kind of saved change has a name so readers know which definition applies. Contributors
can run its working example through new code to check that records in that form can still be
read. Without this, an update could leave people unable to read older records.

## What it is responsible for

Keep the example for each event tied to its data check.

## Main files

[definition.ts](definition.ts) pairs the stream and event names with their
description, schema and example. [definition.types.ts](definition.types.ts)
describes the fields shared by every entry. Its `EventPayload` type limits a
writer to plain fields before the catalogue checks the named event.

[example.ts](example.ts) supplies a sample digest. It identifies no saved record.

## How it connects

The builder uses Zod types. The [registry](../../main/src/registry.ts)
collects the descriptions. The [package guide](../README.md) shows where the
event log uses them.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-definitions` at the repository root.
