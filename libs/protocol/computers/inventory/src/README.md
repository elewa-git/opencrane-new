# Computer list fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about computers](../../README.md) › [Computer inventory](../README.md) › Computer list fields

**Managing an organisation's computers**

Load the computer list → **Check each row** → Show the computer picker

Owners and admins need a dependable list of the personal and shared computers in their
organisation. This guide covers the fields in that list, including the assistant on each row
and the time the list was loaded. Private details used to run a computer stay out of the
public row.

## What it is responsible for

Keep the public row separate from the private fields used by the service
that runs the computer.

## Main files

[`computers.ts`](computers.ts) checks each assistant and the time the list was loaded.
[`computers.types.ts`](computers.types.ts) derives the fields that Server and
Projections share. [`status.ts`](status.ts) names the states used by the picker.
[`status-schema.ts`](status-schema.ts) checks them in both lists.

## How it connects

Projections supplies the rows and Server adds the load time, so the picker can show each
computer's status.

[Projections](../../../../projections/computers/src/computers.ts) supplies each row.
[Server](../../../../../apps/server/src/computers/routes.ts) supplies the load time.
The checks use Zod and do not read the database.

### Business logic

- The public row and the private service fields are kept separate.
- Both lists accept the same set of status names.
- These checks do not read the database.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-computers-inventory` at the root.
