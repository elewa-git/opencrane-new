# Model and tool access implementation

Before an assistant uses a model or tool, OpenCrane checks who is asking, what they can use and
whether recorded spending has reached a limit.

## What it is responsible for

Check membership, tool policy and the caller’s account. Record usage when it arrives. Once spending
reaches a limit, refuse new paid calls in that scope. Calls already running can still add to the
total.

## Main files

- [`memory-lineage.ts`](memory-lineage.ts) checks whether a fact and its sources are still usable.
- [People](../../people/README.md) reads current membership, appointment and admission details.
- [`member-authority.ts`](member-authority.ts) checks whether a member is active.
- [`mcp.ts`](mcp.ts) checks policy for calls to tools using the Model Context Protocol (MCP).
- [ChatGPT requests](chatgpt/README.md) handle signed commands and encrypted grants.
- [Personal plans](admission/chatgpt/README.md) link the account and check which offers apply.
  Offline tests use a personal grant for one reply from a simulated provider.
- [Model and web access](admission/README.md) checks the turn before allowing a request.
- [Model selection](selection/README.md) keeps the available connections and saved choices.
- [decision-context.ts](decision-context.ts) checks model access and matches a private turn
  to the payer saved with its message. Live calls still use the organisation's budget.
- [decision.ts](decision.ts) checks the computer and turn passes. [Route checks](admission/decision-turn-token.ts)
  keep simulated personal replies separate from permission to forward paid requests.
- [routing.ts](routing.ts) prepares the computer request. [gateway.ts](gateway.ts) routes
  a personal test call to the local Models process.
- [root-budget.ts](budgets/root-budget.ts) checks the saved payer for a turn. The
  [budget actor](actor.ts) uses it to prevent competing calls from charging different payers.
- [decision-activity.ts](decision-activity.ts) checks for Stop and finds when the turn was queued.
  It rechecks [chat pauses](admission/providers/decision-provider.ts) before personal renewal and dispatch.
- [model-request.ts](model-request.ts) checks streaming requests and local tools. Offline
  tests also use it to prepare the request body for a personal plan.
- [`state.ts`](state.ts) calculates spending and checks which calls need a reservation.
- [`settlement-amount.ts`](budgets/settlement/settlement-amount.ts) reconciles a call with the usage reported for it.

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
