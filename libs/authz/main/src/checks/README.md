# Access checks

A member's role can change during a request. Check the events that affect
access before saving a change on that member's behalf.

## What it is responsible for

Tell the caller which saved membership changes can affect access. Include
ownership confirmation when it changes the evidence for the member's role.

## Main files

- [authority.ts](authority.ts) rechecks permissions and the streams that can change them.
- [mcp-position.ts](mcp-position.ts) checks what changed since a tool call was approved.
  Only [admissions](../../../../events/tools/calls/README.md) for other calls
  can advance the server position without changing access.
- [catalogue-renewal.ts](catalogue-renewal.ts) rechecks tool availability after a catalogue change.
- [decision-grants.ts](decision-grants.ts) reads model grants, identifies the teams that affect access
  and keeps the order of their receipts.
- [turn-binding-check.ts](turn-binding-check.ts) matches a signed turn to its saved start.
- [turn-origin.ts](turn-origin.ts) checks the saved claim and admission for a scheduled turn.
  Recheck changes before spending or using a tool, including a free tool.
- [member-state-types.ts](member-state-types.ts) lists changes to a member's recorded state.

## How it connects

The [AI access library](../../../../models/README.md) uses the list for ownership
and turn checks. [Events](../../../../events/README.md) defines the event data.
When the selected tool server reports an
[inspection](../../../../events/tools/catalogue/README.md), check that its
review still applies before allowing the pending request.
The grant and turn checks name the fields they need when they
[read saved events](../../../../events/envelope/src/fields.ts).

## How to run or test it

Run the [turn checks](../../test/turn-binding-check.test.ts) and membership checks from
the repository root.

```sh
nice -n 10 npx vitest run libs/authz/main/test/{turn-binding-check,member-state-types}.test.ts
```

With the [Models test services](../../../../models/main/README.robot.md#run-and-test),
run `nice -n 10 npx vitest run libs/models/main/test/provider-turn-guards.test.ts`
to check refusals after a change to a signed turn.
