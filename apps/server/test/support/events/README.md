# Saved event fixtures

Use a copy of a saved event to test what Server does when one field has
changed before replay.

## What it is responsible for

Read the fields of one stored JSON object. A test can change or delete a
field in its copy without changing the original. Each test chooses what to
alter and checks how Server responds.

## Main files

[Saved fields](saved-fields.ts) checks the object and copies its values.

## How it connects

[Server tests](../../README.md) use Zod to copy stored records in memory.
The [event catalogue](../../../../../libs/events/README.md) defines the
fields that each kind of event must have. Keep those checks in the
code under test so that it receives the altered fields.

## How to run or test it

With the [Server test services](../../README.md) running, use
`nice -n 10 npx vitest run apps/server/test/audit/audit-resolution.test.ts`.
