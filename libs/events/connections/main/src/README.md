# Secret names in connection records

Connection records identify a saved key so a worker can read the change without the key.

## What it is responsible for

Check the reference before accepting a record. The caller still checks access.

## Main files

[Secret references](secret-reference.ts) defines the accepted prefix and characters.

## How it connects

The [account checks](../../../main/src/connections.ts) use this Zod schema in memory.
The [package guide](../README.md) shows a valid reference.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/main/test/security-rules.test.ts` from the root.
