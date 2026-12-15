# Server request and recovery tests

These tests follow a request from the caller through the server and check
what another request can see after a change.

## What it is responsible for

Check access, responses and saved results together. Some cases repeat a
request after a lost reply or remove a permission while a request is in
progress. Other cases exercise the server's connection to a computer.

## Main files

- [`recall-references.test.ts`](recall-references.test.ts) compares Recall with saved history.
- [auth-flow.test.ts](auth-flow.test.ts) follows sign-in.
- [account-http.test.ts](account-http.test.ts) checks the current member’s Account read.
- [chat-http.test.ts](chat-http.test.ts) checks conversation requests.
- [personal-plan.test.ts](personal-plan.test.ts) exercises the member's subscription connection.
- [bridge-replay.test.ts](bridge-replay.test.ts) checks what happens after reconnecting.
- [Support](support/README.md) sets up identities, services and controlled failures.

## How it connects

The [server implementation](../src/README.md) owns the request and its
access checks. [Website tests](../../web/test/README.md) check how a person
sees the result. See the [server guide](../README.md) for the test services.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/auth-flow.test.ts
```
