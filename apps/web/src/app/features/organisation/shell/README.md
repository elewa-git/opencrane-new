# Organisation frame

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Organisation navigation](../README.md) › Organisation frame

**Running an organisation**

Open organisation settings → **Pick a page from the menu** → Work on that page

Moving between members, groups and tools is easier when the menu stays the same. This frame
surrounds every organisation page, with a sidebar on wide screens and a menu in the header
on phones.

## What it is responsible for

- Show the organisation name and the current page title.
- Offer the same destinations in the sidebar and the phone menu.
- Close the phone menu on a wider screen or when permission ends.

## Main files

[The frame](organisation-shell.component.ts) receives the active page and any
restrictions from its parent. [The template](organisation-shell.component.html)
shares the [navigation menu](../../../elements/dialogs/menu/navigation-menu.component.ts) with other screens.
[The styles](organisation-shell.component.css) start from the [shared frame](../../../elements/shell.css)
and adapt it to organisation pages.

## How it connects

Page selection supplies the current destination, and Overview reports which links to show
after its first successful read.

[Page selection](../../../navigation/app-page.component.ts) supplies the current destination.
The [menu store](../../../../../state/organisation/organisation-shell.store.ts)
keeps the [phone menu](../../../../../state/navigation/phone-menu.store.ts)
open only while the page offers destinations.
[The page list](../../../../../state/navigation/organisation/organisation-pages.ts) names each
route and which permission it needs. [Overview](../overview/README.md) reports
the links to show after its first successful read. The server checks access
again when the member opens a link.

### Business logic

```mermaid
flowchart TD
  decision{"Does permission remain?"} -->|Yes| yesPath["Offer the destinations"]
  decision -->|No| noPath["Close the phone menu"]
```

- Both menus offer the same destinations, and the current page stays selected.
- The phone menu closes on a wider screen or when permission ends.

## How to run or test it

The [navigation tests](organisation-shell.component.spec.ts) compare desktop
and phone destinations, including after a loss of access. From the root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/organisation/shell/*.spec.ts'
```
