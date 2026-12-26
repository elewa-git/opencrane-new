# Server test environment

Check that tests can share a machine and use helpers without depending on another app’s code.

## What it is responsible for

Start a second process while the requested port is occupied. Verify it receives
its own listening port. Build a throwaway workspace to check which app imports
the dependency rules accept and which ones they refuse.

## Main files

- [Listener checks](ephemeral-ports.test.ts) exercise both forms of the Node listener options.
- [Dependency checks](lint-deps.test.ts) import local source and a shared bridge fixture,
  then check that each attempt to import another app’s source fails.

## How it connects

The [port helper](../support/ephemeral-ports.ts) runs only inside the child process.
The [dependency rules](../../../../.dependency-cruiser-tests.mjs) run against the temporary
workspace with the repository’s installed tools.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/harness
```
