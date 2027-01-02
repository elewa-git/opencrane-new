# Saved conversation preferences

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Conversation membership](../README.md) › Saved conversation preferences

**Testing saved member preferences**

Supply archive and read examples → **Check required identifiers** → Refuse invalid or mixed fields

A member can leave a conversation and rejoin later, so archive and last-read choices must
belong to one specific time they joined. These tests check that every saved choice names
that join. If a faulty record passed, choices from an earlier visit could wrongly apply
after the member returns.

## What it is responsible for

Keep the archive flag and the last read position separate. Require a member ID,
a conversation ID and a join event ID on both records.

## Main files

[Preference checks](preferences.test.ts) use independent archive and read examples.
They reject missing identifiers, invalid positions and fields from the other record.

## How it connects

These tests exercise the [saved fields](../src/preferences.ts) in memory.
The [Server tests](../../../../../apps/server/test/conversations/direct/closing.test.ts)
also check that leaving and rejoining starts a fresh set of choices.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/conversations/membership/test`.
See the [package guide](../README.md) for related checks.
