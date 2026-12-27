# Server test environment

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Server test environment

**Checking Server changes**

Prepare the test machine → **Check ports and imports** → Run the Server tests

Server tests often share a machine, so two processes may ask for the same port. These tests
check that the second process receives its own port and that Server cannot use another app's
private code. A failure could mean tests interfere with each other or an unwanted dependency
goes unnoticed.

## What it is responsible for

Start a second process while the requested port is occupied. Verify it receives
its own listening port. Build a throwaway workspace to check which app imports
the dependency rules accept and which ones they refuse.

## Main files

- [Listener checks](ephemeral-ports.test.ts) exercise both forms of the Node listener options.
- [Dependency checks](lint-deps.test.ts) import local source and a shared bridge fixture,
  then check that each attempt to import another app’s source fails.

## How it connects

Server tests rely on the port helper in child processes, while the dependency rules are
tried against a throwaway workspace.

The [port helper](../support/ephemeral-ports.ts) runs only inside the child process.
The [dependency rules](../../../../.dependency-cruiser-tests.mjs) run against the temporary
workspace with the repository’s installed tools.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/harness
```
