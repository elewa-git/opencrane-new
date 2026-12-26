# Private Memory installation checks

A saved privacy result belongs to one silo and installation. Replacing the
container or its event store can invalidate the result.

## What it is responsible for

Run a fixed command in the container chosen by the deployment owner.
Stop the check and its children on timeout, excessive output or loss of
the connection to the collector.

## Main files

- [reader.ts](reader.ts) inspects the local host, container and image. It runs the
  supervised event stream check with the validator chosen by Isolation.
- [container-process.ts](container-process.ts) runs Docker, bounds the output
  and validates each reply with the schema the caller supplied.
- [supervisor.mjs](supervisor.mjs) stops the child processes inside the container.

## How it connects

[Personal tools](../chat/personal-memory-tools.ts) and the
[budget leader](../models-main.ts) use this reader.
[Isolation](../../../../libs/isolation/main/src/protection/deployment.ts)
compares the silo, image, container and event stream with the saved result.
The [collector](../../../../scripts/private-memory-qualification/README.md)
uses the same supervisor when it gathers the original evidence.

## How to run or test it

From the repository root, run the tests with local Docker access. The timeout
test waits for the full two minutes before checking the container for children.

```sh
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs \
  container-process.test.ts result.test.ts
```
