# Tool requests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Tool requests

**Approving an assistant's tool call**

Receive the assistant's request → **Check its arguments and conversation** → Pass it on for a permission decision

## What this is

When an assistant asks to read a record, the approval must cover that exact request in that
conversation. This package checks the tool name, the supplied details and the conversation
it belongs to. It grants no access itself.

## Where it fits

The Approver uses these checks through Models to understand the request, and the Agent
Gateway forwards calls that are permitted.

This [Protocol](../../README.md) package runs in the silo. The
[Approver](../../../../apps/approver/README.md) uses it through
[Models](../../../models/decisions/handler/src/decision.ts) to check what the agent asked
for. The [Agent Gateway](../../../../apps/agent-gateway/README.md) forwards
permitted calls. The [reply check](../../../tools/remote/README.md) uses the
same request identifiers. [Tool calls](../../../events/tools/calls/README.md) defines
the text accepted for the provider's call ID. These checks run in memory without making network
requests, writing events or granting access.

```mermaid
flowchart LR
  agent["Agent on Computer"] -->|tool request| gateway["Agent Gateway"]
  gateway -.->|discovery methods| request
  gateway ---|permission check| approver["Approver"]
  approver -.-> models["Models<br/>access decision"]
  models -.-> request["Protocol<br/>tool requests"]
  request -.-> events["Events<br/>call IDs and argument text"]
  reply["Tools<br/>reply check"] -.-> request
  settings["OAuth settings"] -.->|name spelling| request
```

### Business logic

```mermaid
flowchart TD
  decision{"Do both references match the signed turn?"} -->|Yes| yesPath["Continue to access checks"]
  decision -->|No| noPath["Refuse the request"]
```

- Approval for one set of arguments cannot be reused for another, so the original spelling
  of each number is preserved.
- Both conversation references must match the signed turn, and one mismatch is enough to
  refuse the request.
- Two kinds of request can read the catalogue before any tool is called.
- Callers must also reject reserved tool names before sending a call onwards.

## What it is responsible for

- Check a tool name before a caller uses it in a catalogue or identity request.
- Share the spelling rule with [OAuth settings](../../../tools/credentials/oauth/README.md).
  A caller must also reject reserved names before dispatch.
- Identify the two requests that can read a catalogue before any tool is called.
- Check the protocol version, request identifier, operation and client metadata.
- Require an object of named arguments. Preserve how each number was written.
- Compare both thread references with the thread from the signed turn.

## Processes it handles

**An assistant reads a record.** Models checks the request before it looks
up tool permissions. An earlier approval for a different set of arguments
cannot establish that the member approved this call.

**The client sends two different thread identifiers.** The thread check
refuses the request even if one of them matches the signed turn.

## How to run or test it

Run the tests at the repository root. No model provider or tool is needed.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-requests
nice -n 10 npx vitest run libs/protocol/tools/requests/test
```

Supply the original request body and the verified thread to the checks.

```ts
import { parseMcpCall, requireMcpThread } from '@opencrane/protocol-tools-requests/call';

function checkTurn(body: string, thread: string)
{
  const parsed = parseMcpCall(body);
  requireMcpThread(parsed.call, thread);
  return parsed.args;
}
```

## Where to read more

See the [source guide](src/README.md), [test cases](test/README.md)
and [request fields and limits](README.robot.md).
