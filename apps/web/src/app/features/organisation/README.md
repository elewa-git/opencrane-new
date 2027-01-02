# Organisation navigation

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Organisation navigation

**Running an organisation**

Leave the chat for settings → **Choose a task or admin page** → Complete the task there

Owners and admins need one place to find what requires attention and reach the right
settings. The shared menu and home page bring those tasks and links together, with a way
back to chat.

## What it is responsible for

- Shows each organisation link when the current overview read permits it.
- Keeps links hidden while that read is pending and clears them when access is refused.
- Marks the current page and recognises member, group, assistant-setup and integration addresses.
- Shows a sidebar on larger screens and a keyboard-friendly menu on phones.
- Opens Overview for `/org` and `/org/overview`.
- Keeps tasks visible after a failed refresh and clears them when access is refused.
- Lists recent checks separately. A provider action opens that connection in Models
  & providers. With no provider, the page points to setup alongside other tasks.
- Opens a routine attention row at its saved change history reference.

## Main files

| File | What it does |
| --- | --- |
| [Organisation frame](shell/README.md) | Draw the sidebar, phone header and shared page area. |
| [Addresses and permissions](../../../../state/navigation/organisation/organisation-pages.ts) | Names the pages and matches their addresses. |
| [Overview](overview/README.md) | Shows the task list and safe actions. |
| [Status examples](states/README.md) | Show design examples at `/org/states` outside the menu. |

## How it connects

The server's overview read supplies the tasks and determines which page links the frame may
show.

The [overview store](../../../../state/organisation/README.md) reads tasks from
the server. The frame shows only the links permitted by the current page.
Each task opens an existing admin page or an authorised evidence view.

```mermaid
flowchart LR
  web[Website] --> overview[Overview]
  web --> shell[Organisation frame]
  overview --> store[Overview store]
  store --> server[Server overview read]
  store --> shell
  shell --> admin[Permitted page links]
```

[Page selection](../../README.md) places [People & groups](../people/README.md),
[Models](../models/providers/README.md), [Spending](../models/spending/README.md),
[Integrations](../tools/integrations/README.md) and [Change history](../record/history/README.md)
inside this frame. [Shared controls](../../elements/README.md) supply the brand and phone menu.
Routines still shows an unavailable message.
The menu itself grants no access. The
[server](../../../../../server/src/overview/README.md) checks each page's requests.

### Business logic

- Links stay hidden while permission is being read and are cleared if access is refused.
- Seeing a menu link grants no access, because the server checks each page's requests.
- Tasks remain visible after a failed refresh, but a refusal clears them.
- With no provider connected, the page points to setup alongside other tasks. Routines still
  shows an unavailable message.

### Where to read more

[README.robot.md](README.robot.md) records the task response and browser capture.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false \
  --include='src/app/features/organisation/**/*.spec.ts' --include='../state/navigation/**/*.spec.ts'
```
