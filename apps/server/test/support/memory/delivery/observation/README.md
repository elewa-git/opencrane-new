# Observing local services during Memory tests

Let a test check which files, commands and network connections a private turn
uses. Keep the real system calls available so a test can replace only the
one operation it needs to inspect.

## What it is responsible for

Give Vitest copies of the file and process APIs that it can observe. Opt in
to socket observation separately for tests with a connected Computer.

## Main files

- [Files and processes](process.ts) expose the original Node functions.
- [Sockets](socket.ts) records calls to Node’s network API.

## How it connects

The [delivery tests](../../../../memory/delivery/README.md) import these files
before loading the service under test. The handlers still decide who can
read a fact or keep an answer.

## How to run or test it

Prepare the [Server test services](../../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery
```
