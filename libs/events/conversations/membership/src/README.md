# Membership fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Conversation membership](../README.md) › Membership fields

**Managing conversation membership**

Supply conversation identifiers → **Check membership and audience fields** → Rebuild audience for participation

Readers need to know who was in a conversation at the start and who later joined or left.
These files define the fields for creating or closing a conversation and for changing its
participants. They also check group limits, the order of joins in a child conversation and
the preferences a member saves for one stay.

## What it is responsible for

Identify the first participants and check how a writer names someone joining or leaving.

## Main files

[Membership](membership.ts) defines creation, participant changes and closure.
Its reader returns participant IDs from a checked creation record.
[Groups](groups.ts) check direct and group audiences and the limits for new and saved groups.
[Children](children.ts) check the order of the joins, parent message and request.
[Preferences](preferences.ts) tie an archive flag or read position to one join.

## How it connects

[Conversation fields](../../main/README.md) supplies identifiers and conversation modes.
[Participation](../../../../conversations/main/src/participation/README.md) reads the audience.

### Business logic

- Archive flags and read positions remain tied to one join event.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-conversations-membership`.
The [package guide](../README.md) lists the replay examples.
