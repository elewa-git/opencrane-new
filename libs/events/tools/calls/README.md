# Tool call records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Tool call records

**Running a tool for an assistant**

Tool call is allowed → **Check the call evidence** → Record the outcome

## What this is

When an assistant uses a tool, the reply can be lost even though the tool ran. Trying again
without evidence could repeat the work. This package checks the saved evidence of what was
allowed, that sending started and which outcome was reported.

## Where it fits

This [Tool events](../README.md) package checks data in memory.
An agent on a [Computer](../../../../apps/computer/src/reports/item-reports.ts)
sends a request through the [Agent Gateway](../../../../apps/agent-gateway/README.md).
The Computer uses only the text check. [Models](../../../tools/mcp/dispatch/src/tool-dispatch.ts)
checks the decision and the matching start before recording the result.
[Credential release](../../../tools/credentials/release/README.md) uses the same
request ID to check the start before Gateway can use the member’s key.
The [approval reader](../../../tools/approvals/src/original-call-status.ts)
checks who may see it.

```mermaid
flowchart LR
  computer["Computer"] -.-> text["Call IDs and tool names"]
  protocol["Request validation"] -.-> text
  models["Models"] -.-> dispatch["Dispatch checks"]
  release["Credential release"] -.-> dispatch
  registry["Event registry"] -.-> dispatch
  approvals["Approval reader"] -.-> dispatch
  dispatch -.-> text
```

### Business logic

- The record must identify the exact versions of the tool and its server that the call was
  allowed to use.
- Each start records the tool, connection and revision, and a reported outcome must identify
  that original start.
- An uncertain result is kept separate from a confirmed refusal, because the tool may have
  run.
- The calling services decide whether to admit, send or retry a call.

<details>
<summary>Technical details</summary>

Check tool call identifiers and the evidence recorded when a call is sent.
A missing reply can mean the tool ran. A reader needs the saved evidence
before deciding whether another attempt would repeat work.

</details>

## What it is responsible for

- Check which tool revision, schema and server generation a call was allowed to use.
- Keep the same [text rules](src/tool-call.ts) for a provider call ID in requests and reports.
- Check the tool, connection and revision recorded when a dispatch starts.
- Check which [outcomes](src/tool-dispatch.ts) the gateway or remote adapter can confirm.
- Leave admission, sending the request and permission to retry to the calling services.

## Processes it handles

A remote adapter can report a response, a refusal before sending or an uncertain
result. The saved record must identify the original start. Readers can then
distinguish a confirmed refusal from a lost response.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-calls
nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test/remote-dispatch.test.ts
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/requests/test
```

Check a provider identifier without loading the event registry.

```ts
import { isToolCallText } from '@opencrane/events-tools-calls/text';

const valid = isToolCallText('search:24');
```

## Where to read more

- [Contracts](README.robot.md) lists the evidence required for each outcome.
- [Source guide](src/README.md) links the two checks and their callers.
- [Tool dispatch](../../../tools/dispatch/README.md) interprets the gateway observations.
