# Memory event checks

People supply personal information during welcome and later when saving facts.
The same limits must apply when another part of OpenCrane reads that text.

## What it is responsible for

Keep the rules for text shared by Memory, onboarding and a Computer in one place.

## Main files

[Memory text](text/README.md) checks each string before use.
The [event registry](../main/README.md) still assembles Memory records for replay.

## How it connects

[Memory](../../memory/README.md) controls who can save or recall a fact.
These checks grant no access and store no personal information.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-memory-text`.
See the [text examples](text/README.md#how-to-run-or-test-it) for control characters.
