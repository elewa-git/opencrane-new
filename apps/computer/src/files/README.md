# Files in the workspace

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Files in the workspace

**Sharing files with an assistant**

Someone sends an attachment → **Files enter and leave the workspace** → Results return to the conversation

People often give an assistant a document and expect a finished file in return. This code
places the attachment in the workspace and later finds the files the assistant produced. It
compares the workspace with a snapshot taken before work began.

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

The bridge accepts input and sends results to Server, while the executor carries out the
work inside the workspace.

[Executor requests](../executor/README.md) describe each command the file client sends.
The [bridge](../bridge.ts) accepts input and sends results to Server. The [workspace
probes](../../test/support/probes/README.md) use the same executor as file operations.

### Business logic

```mermaid
flowchart TD
  decision{"Are the requested bytes approved?"} -->|Yes| yesPath["Return them"]
  decision -->|No| noPath["Withhold them"]
```

- File names and sizes are checked.
- Received attachments are written as the workspace user.
- A requested file returns only its approved bytes.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns/artifacts.test.ts
```
