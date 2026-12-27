# Installation stores

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Installation stores

**Adding an integration**

Open the installation page → **Choose and register a tool** → Review tool approval

An administrator can add a tool from a remote address or a hosted package. These stores keep
the search results and draft registration together while the administrator checks the choice
and submits it.

## What it is responsible for

- Cancel a pending search when the query changes or the page closes.
- Allow an admin to inspect a remote address before submitting it.
- Follow a hosted package through its checks and discard stale replies.
- Hide private details if access ends.

## Main files

- [Registry search](registry-search.store.ts) checks results and lists exact matches first.
- [Remote registration](mcp-install.store.ts) follows the address and discovered tools.
- [Hosted registration](hosted-install.store.ts) keeps the exact image with its safety checks.
- [Form choices](installation.types.ts) connect the controls to validated discovery and package states.
- [Store examples](installation.store.spec.ts) cover editing, refusal and stale results.

## How it connects

The installation screens pass on what the administrator enters, then show the replies that
these stores have checked with Server.

The [installation screens](../../../src/app/features/tools/installation/README.md)
forward input and handle focus. These stores call
[Server](../../../../server/src/integrations/README.md) and check its replies
with [Protocol](../../../../../libs/protocol/tools/installation/README.md).
Submitting a registration leaves tool approval to a later review.

### Business logic

```mermaid
flowchart TD
  decision{"Was a registration already sent?"} -->|Yes| yesPath["Check its result"]
  decision -->|No| noPath["Continue checking the draft"]
```

- A pending search is cancelled when the query changes or the page closes.
- An administrator can inspect a remote address before submitting it, and a hosted package
  keeps its exact image with its safety checks.
- Checking an earlier request never starts another registration, and stale replies are
  discarded.
- Private details are hidden if access ends.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/tools/installation/*.spec.ts'
```
