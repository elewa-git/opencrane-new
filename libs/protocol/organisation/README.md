# Organisation messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Organisation messages

**Running an organisation**

Open the organisation area → **Check tasks and permissions** → Show the permitted links

An owner or administrator opening the organisation area wants to see what needs attention
and where they can go. Task summaries and menu permissions travel together in one reply.
After a refresh, the browser can then decide which links to offer.

## What it is responsible for

Keep task summaries and menu permissions together so the browser can decide
which links to offer after a refresh.

## Main files

[Overview](overview/README.md) checks a page of tasks and the status of each source.

## How it connects

The server checks the viewer's access and sends the reply, then the website checks it here
before showing any links.

[Server](../../../apps/server/src/overview/README.md) checks the viewer's access.
[Web state](../../../apps/web/state/organisation/README.md) checks the reply before showing links.

### Business logic

- Each page of tasks also reports the status of the sources behind it.
- A visible menu link does not grant access, because the server checks again when someone
  opens the page.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/organisation` at the root.
