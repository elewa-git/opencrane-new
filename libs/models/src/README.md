# Model and tool access implementation

Before an assistant uses a model or tool, OpenCrane checks who is asking, what they can use and
whether recorded spending has reached a limit.

## What it is responsible for

Check membership, tool policy and the caller’s account. Record usage when it arrives. Once spending
reaches a limit, refuse new paid calls in that scope. Calls already running can still add to the
total.

## Main files

- [`memory-lineage.ts`](memory-lineage.ts) checks whether a fact and its sources are still usable.
- [`ownership.ts`](ownership.ts) reads current membership, appointment and admission details.
- [`member-authority.ts`](member-authority.ts) checks whether a member is active.
- [`mcp.ts`](mcp.ts) checks policy for calls to tools using the Model Context Protocol (MCP).
- [chatgpt](chatgpt/README.md) handles linking a member’s personal ChatGPT account.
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
