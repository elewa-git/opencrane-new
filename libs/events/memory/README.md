# Memory event checks

People supply personal information during welcome and later when saving facts.
The same limits must apply when another part of OpenCrane reads that text.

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
