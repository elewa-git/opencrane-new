# Tool access

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Integrations](../README.md) › Tool access

**Using a tool through an assistant**

Admin grants tool access → **Choose account and permissions** → Assistant requests the tool

A member may have two accounts for the same service and want an assistant to use only one.
Here they choose that account, set permissions for each tool and see why access is available
or missing.

## What it is responsible for

Serve the signed-in member’s choices and explain why access is available or
missing. Keep accounts the member can disconnect visible when a grant ends.
A saved choice still needs a current grant when the assistant uses the tool.

## Main files

- [Tool list](my-tools.ts) shows availability. [Missing accounts](personal-needs-route.ts)
  identifies sign-ins the selected assistant still needs.
- [Account selection](selection-route.ts) chooses a specific revision or clears it.
- [Permissions](tool-permissions.ts) read and save a member’s choices.
  [Explanations](explanation-routes.ts) report why the assistant can use a tool.

## How it connects

Agent Gateway handles the later tool calls, while the tool accounts service checks the saved
selection.

[Server](../../../README.md) checks browser sessions and request origins.
[Tool accounts](../../../../../libs/tools/accounts/README.md) check saved selections.
The [personal connection routes](../personal/README.md) handle sign-in.
[Agent Gateway](../../../../agent-gateway/README.md) handles tool calls.

### Business logic

```mermaid
flowchart TD
  decision{"Is the grant still current?"} -->|Yes| yesPath["Saved choice can apply"]
  decision -->|No| noPath["Explain missing access"]
```

- Accounts the member can disconnect stay visible after a grant ends.

## How to run or test it

Start the [Server test services](../../../README.md). From the repository root,
check membership, tool visibility and stale account choices.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/access
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/access/connection-selection-http.test.ts
```
