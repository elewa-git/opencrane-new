# Navigation on small screens

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Shared controls](../../README.md) › [Dialogs and menus](../README.md) › Navigation on small screens

**Moving around on a phone**

Open the menu → **Move to a page link** → Open the chosen page

On a small screen there is little room for a permanent list of pages. This menu puts those
links within reach and lets a member move between them with the arrow keys.

## What it is responsible for

Move through links in the current menu only. Leave controls in a nested
dialog alone. Let the host decide which links the member can use.

## Main files

The [menu component](navigation-menu.component.ts) handles keyboard events.
The [template](navigation-menu.component.html) holds the links and
the [styles](navigation-menu.component.css) set their size and spacing.

## How it connects

The organisation pages and the workspace supply the links, and the dialog overlay returns
focus when the menu closes.

The [organisation shell](../../../features/organisation/shell/README.md)
and [workspace](../../../features/conversations/workspace/README.md)
supply the page links. The [dialog overlay](../overlay/README.md) returns
focus when the menu closes.

### Business logic

- The host page decides which links the member can use.
- Arrow keys move through the current menu only and leave controls in a nested dialog alone.

## How to run or test it

Run the [workspace navigation checks](../../../features/conversations/workspace/panel/navigation.spec.ts)
from the repository root. Check the arrow keys and closing the menu.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/navigation.spec.ts'
```
