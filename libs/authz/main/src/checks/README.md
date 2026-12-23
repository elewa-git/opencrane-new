# Access checks

A member's role can change during a request. Check the events that affect
access before saving a change on that member's behalf.

## What it is responsible for

Tell the caller which saved membership changes can affect access. Include
ownership confirmation when it changes the evidence for the member's role.

## Main files

- [authority.ts](authority.ts) rechecks permissions and the streams that can change them.
- [catalogue-renewal.ts](catalogue-renewal.ts) rechecks tool availability after a catalogue change.
- [decision-grants.ts](decision-grants.ts) reads model grants and keeps the order of their receipts.
- [member-state-types.ts](member-state-types.ts) lists changes to a member's recorded state.

## How it connects

The [AI access library](../../../../models/README.md) uses the list for ownership
and turn checks. [Events](../../../../events/README.md) defines the event data.

## How to run or test it

Run `nice -n 10 npx vitest run libs/authz/main/test/member-state-types.test.ts`
from the repository root.
