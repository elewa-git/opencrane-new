# Model and tool access implementation

Before an assistant uses a model or tool, OpenCrane checks who is asking, what they can use and
whether recorded spending has reached a limit.

## What it is responsible for

Check membership, tool policy and the caller’s account. Record usage when it arrives. Once spending
reaches a limit, refuse new paid calls in that scope. Calls already running can still add to the
total.

## Main files

- [`member-authority.ts`](member-authority.ts) checks whether a member is active.
- [`mcp.ts`](mcp.ts) checks policy for calls to tools using the Model Context Protocol (MCP).
- [chatgpt](chatgpt/README.md) links and renews a member’s personal ChatGPT account.
  Offline tests use that grant for one reply from a simulated provider.
- [decision-context.ts](decision-context.ts) checks the requester's model access. Offline tests
  check the chat creator's consent separately. Live calls still use the organisation's budget.
- [model-request.ts](model-request.ts) checks streaming requests and local tools. Offline
  tests also use it to prepare the request body for a personal plan.
- [`state.ts`](state.ts) calculates totals from saved spending changes.
- [`settlement-amount.ts`](settlement-amount.ts) reconciles a call with the usage reported for it.

## How it connects

The [server](../../../apps/server/README.md) starts the models process. The [permission service
client](../../authz/README.md) checks access relationships. The
[protocol](../../protocol/README.md) defines what the browser sees.

See the [models guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/models
```
