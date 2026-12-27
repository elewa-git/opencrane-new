# Organisation tasks and menus

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Organisation tasks and menus

**Running an organisation**

Open the overview → **Check outstanding tasks** → Follow a task link

Owners and administrators need to know which organisation tasks are waiting for them. This
part keeps the latest checked list and its source times, so a failed refresh is easy to
distinguish from current information.

## What it is responsible for

- Keep the latest list and its source times while a refresh is in progress.
- Treat an unsupported task, action or source as a failed read. Keep the last
  authorised page and links until a complete reply replaces them.
- Follow the cursor returned by the server. Restart once when it has expired.
- Remove tasks and access to links together if the server refuses the read.
- Ignore late replies after the page closes or access ends.

## Main files

- [Overview](overview.store.ts) checks replies and translates task links
  into browser addresses. Its [page state and controls](overview.types.ts) ask the page to
  restore keyboard focus or update the menu.
- [Organisation menu](organisation-shell.store.ts) uses the active page to
  keep phone and desktop navigation in step. Its [phone menu](../navigation/phone-menu.store.ts)
  closes when a refusal leaves no permitted destinations.

## How it connects

The overview screen uses it for one visit to show tasks and keep the phone and desktop menus
in step.

The [overview](../../src/app/features/organisation/overview/README.md) opens
a store for one visit. It reads `GET /api/org/overview` from the
[server](../../../server/src/overview/README.md) and checks the reply with
[Protocol](../../../../libs/protocol/organisation/overview/src/overview.ts). The
[page list](../navigation/organisation/organisation-pages.ts) matches the permissions to
destinations. Each page still checks access when it opens.

### Business logic

- An incomplete or unsupported reply leaves the last authorised list and links in place.
- A refusal removes both tasks and links.
- If the saved place in a long list has expired, the read restarts once.

## How to run or test it

From the repository root, check page reads, refusal and late replies with

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='../state/organisation/*.spec.ts' \
  --include='src/app/features/organisation/**/*.spec.ts'
```
