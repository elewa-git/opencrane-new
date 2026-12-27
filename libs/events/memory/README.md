# Memory event checks

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Memory event checks

**Saving and recalling personal facts**

Receive personal text or edits → **Check text and record fields** → Let Memory decide access

People give personal details during welcome and later when they save facts, and several
parts of OpenCrane read that text. This group of packages gives Memory, onboarding and
Computers the same text limits. It also gives the event registry and cleanup worker the same
names for fact changes, and checks which facts a private turn refers to without copying
their text.

## What it is responsible for

Keep text validation shared by Memory, onboarding and a Computer.
Give the event registry and cleanup worker the same names for changes to a fact.
Check references saved for a private turn without copying its fact text.

## Main files

[Turn records](context/README.md) check the saved references before a caller uses them.
[Fact changes](changes/README.md) identifies corrections, removals and cleanup receipts.
[Memory text](text/README.md) checks each string before use.
The [event registry](../main/README.md) still assembles Memory records for replay.

## How it connects

[Memory](../../memory/README.md) controls who can save or recall a fact.
These checks grant no access and store no personal information.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-memory-text`.
Run `nice -n 10 npm run typecheck -w @opencrane/events-memory-context` for turn records.
Run `nice -n 10 npm run check:events` to compare event names with the catalogue.
See the [text examples](text/README.md#how-to-run-or-test-it) for control characters.
