# Observing local services during Memory tests

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Server](../../../../../README.md) › [Server request and recovery tests](../../../../README.md) › [Server test fixtures](../../../README.md) › [Memory tool fixtures](../../README.md) › [Memory delivery fixtures](../README.md) › Observing local services during Memory tests

**Checking delivery of private Memory**

Make file, command and network activity visible → **Run a private turn** → Inspect the files, commands and connections used

A reply can look correct while the service behind it opens an unexpected file or connection.
These helpers let a test watch those local actions and replace a single operation when
needed. A failed check could mean that a private turn touched something it should have left
alone, or missed an operation the test expected.

## What it is responsible for

Give Vitest copies of the file and process APIs that it can observe. Opt in
to socket observation separately for tests with a connected Computer.

## Main files

- [Files and processes](process.ts) expose the original Node functions.
- [Sockets](socket.ts) records calls to Node’s network API.

## How it connects

Delivery tests load these helpers before the service they examine, while the usual handlers
still decide who can read a fact or keep an answer.

The [delivery tests](../../../../memory/delivery/README.md) import these files
before loading the service under test. The handlers still decide who can
read a fact or keep an answer.

### Business logic

- Network connections are watched only when a test with a connected Computer asks for it.

<details>
<summary>Technical details</summary>

Let a test check which files, commands and network connections a private turn
uses. Keep the real system calls available so a test can replace only the
one operation it needs to inspect.

</details>

## How to run or test it

Prepare the [Server test services](../../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery
```
