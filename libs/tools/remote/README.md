# Remote MCP calls

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Remote MCP calls

**Using a tool in chat**

Gateway permits the call → **Send request and check reply** → Agent receives checked reply

## What this is

When an assistant asks an outside service for something like a quote, the reply could belong
to another request or contain a copied login token. This step sends the permitted request
and checks what comes back before it can reach the member's chat.

## Where it fits

The dispatcher in Agent Gateway supplies the approved call and any released account key,
then records the outcome before the agent sees the reply.

Within [Tools](../README.md), [Agent Gateway](../../../apps/agent-gateway/README.md) accepts a permitted
tool call from the agent's computer. Its [dispatcher](../../models/main/src/mcp-dispatch.ts)
uses this library to check the saved tool description, send the allowed request and check the reply.
[Isolation](../../isolation/README.md) handles the network exchange.
The [personal dispatcher](../../models/main/src/personal-mcp-dispatch.ts) keeps the
permit and asks the broker for a key once. The adapter receives the key only
at the final send. It never reads the secret store.

```mermaid
flowchart LR
  gateway["Agent Gateway<br/>authorised call"] -->|permitted request| dispatch["Models<br/>tool dispatch"]
  dispatch -->|one approved call and its time limits| checks["Remote MCP adapter"]
  checks -->|attach the released key| network["Isolation<br/>HTTPS exchange"]
  checks -.-> events["Events<br/>JSON fields"]
  checks -.-> secrets["Secrets<br/>credential checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Matching, safe result?"} -->|Yes| yesPath["Return original reply"]
  decision -->|No| noPath["Return safe error"]
```

- The server must have declared support for the reviewed revision before anything is sent.
- A key is refused if no deadline was set for starting the request.
- A personal call follows the earliest deadline and stops if the caller leaves while the
  connection is pending.
- Once a personal request has been sent, it keeps its usual reply timeout.
- A safe reply that matches its request is returned unchanged, including prices and
  formatting.
- A remote error or copied credential is replaced with a fixed error that omits private
  details.

## What it is responsible for

- Send the approved bytes with the reviewed revision and any released account key.
  Refuse a key if the dispatcher omitted the deadline for starting the request.
- For a personal call, apply the earliest deadline and stop a pending connection
  if the caller leaves. Once sent, the request keeps its usual reply timeout.
- Wait for the caller to record the outcome before replying to the agent.
- Check the server declared support for the reviewed revision before a send.
- Match the reply to the same request, including the type of its identifier.
- Return the original bytes of a safe result. Replace a remote error or copied
  credential with a fixed error that omits private details.

## Processes it handles

**An assistant asks for a quote.** The server returns a quote with the
same request identifier. The gateway passes the checked response through
without changing the price or its formatting.

**A tool echoes a login token.** The gateway checks the response body and
content type. It returns a safe error and leaves out the request identifier
if that also contains the token.

## How to run or test it

Run from the repository root. The tests use local examples and need no live tool.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-remote
nice -n 10 npx vitest run libs/tools/remote/test
```

Check the saved capability before opening a connection.

```ts
import { requireRemoteRevision } from '@opencrane/tools-remote/revision';

const discovery = '{"capabilities":{"experimental":{"io.opencrane/expectedRevision":{}}}}';
requireRemoteRevision(discovery);
```

## Where to read more

See the [source guide](src/README.md), [examples](test/README.md) and
[exact reply contract](README.robot.md). The [catalogue](../catalogue/README.md)
describes how a server's tools are reviewed.
