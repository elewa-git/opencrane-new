# Audience and permission checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool access](../README.md) › Audience and permission checks

**Publishing a tool server**

Receive the access reply → **Read grants and progress** → Show or confirm access

An admin may be editing access while earlier changes are still taking effect. These checks
read tool grants, permission changes and the saved references used to follow them up.
Editing can show pending changes, but publication needs current results.

## What it is responsible for

Use current results for publication and allow pending results while editing.

## Main files

[Audience checks](tool-access.ts) also limit tool names in links to an explanation.
[Membership checks](membership.ts) also apply to [saved grants](../../facts/src/integration-facts.ts).
[Audience types](tool-access.types.ts) describe the checked lists and saved reference.

## How it connects

The Web stores read these checked fields after a reply arrives, using the recipient choices
and grant results defined by Model access.

The [Web stores](../../../../../apps/web/state/tools/access/README.md)
read these fields after the HTTP call. [Model access](../../../models/access/README.md)
defines recipient choices and the result of changing a grant.

### Business logic

```mermaid
flowchart TD
  decision{"Is the result still pending?"} -->|Yes| yesPath["Show it while editing"]
  decision -->|No| noPath["Continue the publication check"]
```

- Publication requires current results, while editing may show pending ones.
- Tool names are limited in links that explain someone's access.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-access` at the root.
