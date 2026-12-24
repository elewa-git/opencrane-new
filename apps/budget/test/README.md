# Writer startup checks

Check that only a started writer reaches the private services.

## What it is responsible for

Exercise normal shutdown, a failed replay and a service failure. Keep the
selected paying group and spending limits visible in the assertions.

## Main files

[main.test.ts](main.test.ts) checks the exact connection used under the lease.

## How it connects

These tests use the [event store fixture](../../../libs/event-store/main/test/testing.ts)
and a controlled database connection. They run [Budget](../src/main.ts) without a gateway.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test` from the repository root.
