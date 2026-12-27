# Saved conversation preferences

Check what a member can save for a particular stay in a conversation.

## What it is responsible for

Keep the archive flag and the last read position separate. Require a member ID,
a conversation ID and a join event ID on both records.

## Main files

[Preference checks](preferences.test.ts) use independent archive and read examples.
They reject missing identifiers, invalid positions and fields from the other record.

## How it connects

These tests exercise the [saved fields](../../main/src/preferences.ts) in memory.
The [Server tests](../../../../../apps/server/test/conversations/direct/closing.test.ts)
also check that leaving and rejoining starts a fresh set of choices.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/conversations/membership/test`.
See the [package guide](../README.md) for related checks.
