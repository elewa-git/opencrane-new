# Organisation messages

Check the information an owner or administrator sees when opening the organisation area.

## What it is responsible for

Keep task summaries and menu permissions together so the browser can decide
which links to offer after a refresh.

## Main files

[Overview](overview/README.md) checks a page of tasks and the status of each source.

## How it connects

[Server](../../../apps/server/src/overview/README.md) checks the viewer's access.
[Web state](../../../apps/web/state/organisation/README.md) checks the reply before showing links.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/organisation` at the root.
