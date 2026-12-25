# Tool permissions on a Computer

Keep the right to call a tool attached to the turn that received it.

## What it is responsible for

Identify a pending call after an approval. The bridge can report that a call is
waiting without disclosing its arguments or the original request bytes.

## Main files

- [Proxy types](proxy.types.ts) describe the grant, the retained request and the
  smaller message sent to the bridge.
- [Message checks](messages.ts) bound incoming requests and gateway replies.
  They distinguish a request for approval from a final refusal.

## How it connects

The [local proxy](../proxy.ts) installs the grant. The [MCP proxy](../mcp-proxy.ts)
keeps the call in memory and releases the bytes when the connection closes.
The [turn driver](../../turns/driver/turn-driver.types.ts) can ask about a pending
call before retrying it.

## How to run or test it

From the repository root, check that expired grants and other threads cannot
reuse the request.

```sh
nice -n 10 npx vitest run apps/computer/test/gateway/mcp-proxy.test.ts
```
