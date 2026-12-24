# Organisation menu

Show the pages available to the signed-in member and match the selected
page to the browser address.

## What it is responsible for

Recognise organisation links, including a particular member or team.
Use the permissions in the overview reply to decide which links to show.
Server checks access to each operation independently.

## Main files

[Page identifiers](organisation-pages.types.ts) keep the menu and route names
in agreement. [Route helpers](organisation-pages.ts) match addresses and
choose links using the overview response.

## How it connects

[Overview](../../organisation/README.md) receives the permissions.
[The organisation shell](../../../src/app/features/organisation/README.md)
uses the page list for the menu. These helpers make no requests.

## How to run or test it

Run the [menu and address tests](organisation-pages.spec.ts) from the root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/navigation/organisation/*.spec.ts'
```
