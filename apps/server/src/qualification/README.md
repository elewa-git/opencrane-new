# Private Memory installation checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Private Memory installation checks

**Checking a private Memory installation**

Choose the container → **Run the privacy check** → Compare the saved result

Before relying on private Memory, the deployment owner needs evidence from the installation
that is actually running. This step inspects the chosen container and runs a fixed check
inside it. The result belongs to that one installation.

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

Personal tools and the service that controls spending use these checks. A separate privacy
check compares the container and its event history with the saved result.

[Personal tools](../chat/personal-memory-tools.ts) and the
[budget leader](../models-main.ts) use this reader.
[Isolation](../../../../libs/isolation/qualification/src/deployment.ts)
compares the silo, image, container and event stream with the saved result.
The [collector](../../../../scripts/private-memory-qualification/README.md)
uses the same supervisor when it gathers the original evidence.

### Business logic

```mermaid
flowchart TD
  decision{"Installation matches saved result?"} -->|Yes| yesPath["Result still applies"]
  decision -->|No| noPath["Result cannot be relied on"]
```

- Replacing the container or its event store can invalidate an earlier result.
- A timeout, excessive output or a lost collector connection stops the check and its child
  processes.

## How to run or test it

From the repository root, run the tests with local Docker access. The timeout
test waits for the full two minutes before checking the container for children.

```sh
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs \
  container-process.test.ts result.test.ts
```
