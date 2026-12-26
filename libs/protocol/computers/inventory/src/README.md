# Computer list fields

Check an organisation's list of personal and shared computers.

## What it is responsible for

Keep the public row separate from the private fields used by the service
that runs the computer.

## Main files

[`computers.ts`](computers.ts) checks each assistant and the time the list was loaded.
[`computers.types.ts`](computers.types.ts) derives the fields that Server and
Projections share. [`status.ts`](status.ts) names the states used by the picker.
[`status-schema.ts`](status-schema.ts) checks them in both lists.

## How it connects

[Projections](../../../../projections/main/src/computers.ts) supplies each row.
[Server](../../../../../apps/server/src/computers/routes.ts) supplies the load time.
The checks use Zod and do not read the database.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-computers-inventory` at the root.
