# Files in the workspace

Move attachments into the workspace and report files the assistant produced.

## What it is responsible for

Check names and sizes, take a snapshot before work starts and return only the approved bytes
of a requested file.

## Main files

- [File descriptions](metadata/README.md) distinguish received uploads and outgoing files.
- [artifacts.ts](artifacts.ts) runs the scanner and validates its results.
- [artifacts.py](artifacts.py) compares workspace files with the saved snapshot.
- [file-rules.ts](file-rules.ts) checks file references used by the bridge.
- [files.ts](files.ts) exchanges packets and delegates workspace work to the executor.
- [receive-file.py](receive-file.py) writes a received attachment as the workspace user.

## How it connects

[Executor requests](../executor/README.md) describe each command the file client sends.
The [bridge](../bridge.ts) accepts input and sends results to Server. The [workspace
probes](../../test/support/probes/README.md) use the same executor as file operations.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns/artifacts.test.ts
```
