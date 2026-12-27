# Organisation menu

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Opening a page](../README.md) › Organisation menu

**Managing an organisation**

Load the overview → **Choose permitted links** → Open an organisation page

Members of the same organisation may be allowed to see different pages. This part uses the
permissions in the overview reply to choose the menu links. It also recognises addresses for
a particular member or team, so the right menu item stays selected.

## What it is responsible for

Recognise organisation links, including a particular member or team.
Use the permissions in the overview reply to decide which links to show.
Server checks access to each operation independently.

## Main files

[Page identifiers](organisation-pages.types.ts) keep the menu and route names
in agreement. [Route helpers](organisation-pages.ts) match addresses and
choose links using the overview response.

## How it connects

The organisation screen uses the resulting page list to draw its menu.

[Overview](../../organisation/README.md) receives the permissions.
[The organisation shell](../../../src/app/features/organisation/README.md)
uses the page list for the menu. These helpers make no requests.

### Business logic

```mermaid
flowchart TD
  decision{"Page permitted?"} -->|Yes| yesPath["Show its link"]
  decision -->|No| noPath["Leave it out"]
```

- A visible link grants no access by itself, because the server checks every operation
  independently.

## How to run or test it

Run the [menu and address tests](organisation-pages.spec.ts) from the root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/navigation/organisation/*.spec.ts'
```
