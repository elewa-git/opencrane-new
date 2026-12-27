# Audience and permission checks

Read tool grants, permission changes and saved command references.

## What it is responsible for

Use current results for publication and allow pending results while editing.

## Main files

[Audience checks](tool-access.ts) also limit tool names in links to an explanation.
[Membership checks](membership.ts) also apply to [saved grants](../../facts/src/integration-facts.ts).
[Audience types](tool-access.types.ts) describe the checked lists and saved reference.

## How it connects

The [Web stores](../../../../../apps/web/state/tools/access/README.md)
read these fields after the HTTP call. [Model access](../../../models/access/README.md)
defines recipient choices and the result of changing a grant.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-access` at the root.
