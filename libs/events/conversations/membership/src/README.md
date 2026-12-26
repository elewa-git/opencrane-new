# Membership fields

Read the audience at creation and the record of a later change.

## What it is responsible for

Identify the first participants and check how a writer names someone joining or leaving.

## Main files

[Membership](membership.ts) defines creation, participant changes and closure.
Its reader returns participant IDs from a checked creation record.

## How it connects

[Conversation fields](../../main/README.md) supplies group and child checks.
[Participation](../../../../conversations/main/src/participation/README.md) reads the audience.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-conversations-membership`.
The [package guide](../README.md) lists the replay examples.
